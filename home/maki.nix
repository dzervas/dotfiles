{ config, lib, pkgs, ... }: let
  # Same containment as pis/sand: a per-project writable home, the project tree,
  # the shared Atuin agent profile, host config read-only, no host secrets or
  # Docker/keyring sockets. The Maki memory patch uses the same Atuin profile.
  makiSandbox = pkgs.mkNixPak {
    config = { sloth, ... }: {
      app.package = pkgs.maki;
      dbus.enable = false;
      gpu.enable = true;

      bubblewrap = {
        network = true;
        dieWithParent = true;
        # TUI: stay in the terminal's foreground process group (nixpak#193)
        sharePgid = true;
        tmpfs = [ "/tmp" ];

        bind = {
          # $MAS_* come from the makis wrapper below
          rw = [
            [
              "$MAS_HOME"
              "$HOME"
            ]
            "$MAS_PROJECT"
            "$HOME/.local/share/atuin-agent"
            # Provider credentials/OAuth tokens, shared across project sandboxes.
            "$HOME/.local/state/maki/auth"
            "$HOME/.config/gcx"
            "$HOME/.config/.wrangler/config/agents.toml"
          ];
          # After NixPak's own /etc/resolv.conf bind, so the copy wins
          ro = lib.mkAfter [
            [
              "$MAS_ETC/resolv.conf"
              "/etc/resolv.conf"
            ]
            [
              "$MAS_ETC/passwd"
              "/etc/passwd"
            ]
            [
              "$MAS_ETC/group"
              "/etc/group"
            ]
            "/etc/static"
            "/etc/nix"
            "/etc/ssl"
            "/etc/nsswitch.conf"
            "/etc/protocols"
            "/etc/services"
            "/run/current-system/sw"
            (sloth.concat' "/etc/profiles/per-user/" (sloth.env "USER"))
            "/run/binfmt"
            "/bin"
            "/usr/bin"
            "/lib"
            "/lib64"

            # Builds read CPU topology here; keep parity with pis.
            "/sys/devices/system/cpu"

            "$HOME/.config/maki"
            "$HOME/Lab/dotfiles/maki"
            "$HOME/.config/atuin-agent"
            "$HOME/.config/jj"
            "$HOME/.config/git"
            "$HOME/.config/gh-agent"
            "$HOME/.config/fish"
            "$HOME/.cache/pi-mcp-gateway/authorization"
          ];
          # gpu.enable covers /dev/dri only
          dev = [
            "/dev/nvidiactl"
            "/dev/nvidia0"
            "/dev/nvidia-uvm"
            "/dev/nvidia-modeset"
          ];
        };

        env = {
          CI = "1";
          GH_CONFIG_DIR = sloth.concat' sloth.homeDir "/.config/gh-agent";
          ATUIN_CONFIG_DIR = sloth.concat' sloth.homeDir "/.config/atuin-agent";
          ATUIN_DATA_DIR = sloth.concat' sloth.homeDir "/.local/share/atuin-agent";
          ATUIN_SESSION = "agent-memory";
        };
      };
    };
  };

  # Maki's mcp.toml expands an env var; Pi reads this file with !cat instead.
  mcpGatewayAuthorization = ''
    if [[ -r "$HOME/.cache/pi-mcp-gateway/authorization" ]]; then
      MCP_GATEWAY_AUTHORIZATION="$(${pkgs.coreutils}/bin/cat "$HOME/.cache/pi-mcp-gateway/authorization")"
      export MCP_GATEWAY_AUTHORIZATION
    fi
  '';

  maki = pkgs.writeShellApplication {
    name = "maki";
    text = ''
      ${mcpGatewayAuthorization}
      exec ${lib.getExe pkgs.maki} "$@"
    '';
  };

  # Computes what NixPak can't: one persistent home per project, directories the
  # bind mounts need, and the secrets to drop.
  makis = pkgs.writeShellApplication {
    name = "makis";
    text = ''
      project_dir="$PWD"
      MAS_PROJECT="$project_dir"
      if [[ "$project_dir" == "$HOME"/Lab/work/* ]]; then
        MAS_PROJECT="$HOME/Lab/work"
      fi
      sandbox_dir="$HOME/.cache/maki/sandboxes/$(printf '%s' "$project_dir" | ${pkgs.coreutils}/bin/sha256sum | ${pkgs.coreutils}/bin/cut -d' ' -f1)"
      MAS_HOME="$sandbox_dir/home"
      MAS_ETC="$sandbox_dir/etc"

      if [[ "$project_dir" == "$HOME"/* ]]; then
        project_parent="$(${pkgs.coreutils}/bin/dirname "$MAS_PROJECT")"
        ${pkgs.coreutils}/bin/mkdir -p "$MAS_HOME/''${project_parent#"$HOME"/}"
      fi

      ${pkgs.coreutils}/bin/mkdir -p \
        "$MAS_HOME/.config/maki" \
        "$MAS_HOME/.config/atuin-agent" \
        "$MAS_HOME/.config/jj" \
        "$MAS_HOME/.config/git" \
        "$MAS_HOME/.config/gh-agent" \
        "$MAS_HOME/.config/fish" \
        "$MAS_HOME/.local/share/atuin-agent" \
        "$MAS_HOME/.local/share/maki" \
        "$MAS_HOME/.local/logs/maki" \
        "$MAS_HOME/.local/state/maki/auth" \
        "$MAS_HOME/.cache/maki" \
        "$MAS_HOME/.cache/pi-mcp-gateway" \
        "$MAS_HOME/Lab/dotfiles/maki" \
        "$MAS_ETC" \
        "$HOME/.local/share/atuin-agent" \
        "$HOME/.local/state/maki/auth"

      # Copied: a nested sand can't bind them once the host has replaced them under
      # its long-running parent
      ${pkgs.coreutils}/bin/cp -f /etc/resolv.conf /etc/passwd /etc/group "$MAS_ETC/"

      ${mcpGatewayAuthorization}

      unset ${
        lib.concatStringsSep " " [
          "VAULT_TOKEN"
          "AWS_ACCESS_KEY_ID"
          "AWS_SECRET_ACCESS_KEY"
          "AWS_SESSION_TOKEN"
          "AWS_PROFILE"
          "AZURE_CLIENT_ID"
          "AZURE_CLIENT_SECRET"
          "AZURE_TENANT_ID"
          "CLOUDFLARE_API_TOKEN"
          "DIGITALOCEAN_TOKEN"
          "DIGITALOCEAN_ACCESS_TOKEN"
          "GITHUB_TOKEN"
          "GH_TOKEN"
          "GITLAB_TOKEN"
          "GOOGLE_APPLICATION_CREDENTIALS"
          "OPENAI_API_KEY"
          "ANTHROPIC_API_KEY"
          "GEMINI_API_KEY"
          "SSH_AUTH_SOCK"
          "GPG_AGENT_INFO"
          "KRB5CCNAME"
        ]
      }

      export MAS_PROJECT MAS_HOME MAS_ETC
      exec ${lib.getExe makiSandbox.config.script} "$@"
    '';
  };

in {
  home = {
    packages = [
      maki
      makis
    ];
    file = {
      ".config/maki/init.lua".source =
        config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/Lab/dotfiles/maki/init.lua";
      ".config/maki/providers.toml".source =
        config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/Lab/dotfiles/maki/providers.toml";
      ".config/maki/mcp.toml".source =
        config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/Lab/dotfiles/maki/mcp.toml";
    };
  };
}
