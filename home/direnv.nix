{ pkgs, ... }: {
  home.packages = with pkgs; [
    # devenv's Nix 2.35 fork needs libgit2 1.x: https://github.com/NixOS/nixpkgs/issues/606560
    (devenv.override {
      nixVersions = pkgs.nixVersions // {
        nixComponents_git = pkgs.nixVersions.nixComponents_git.overrideScope (_finalScope: _prevScope: {
          inherit (pkgs) libgit2;
        });
      };
    })
  ];

  programs.direnv = {
    enable = true;
    # nix-direnv.enable = true; # Still breaks
    stdlib = builtins.readFile ./direnvrc;

    config.global = {
      # disable_stdin = true;
      strict_env = true; # set -euo pipefail
      warn_timeout = "30s";
    };
  };

  # Fix `use flake`
  nix.settings.experimental-features = [
    "nix-command"
    "flakes"
  ];
}
