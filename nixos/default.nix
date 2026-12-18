{ config, lib, pkgs, ... }: {
  imports = [
    ./1password.nix
    # ./apparmor.nix
    ./bluetooth.nix
    ./camera.nix
    ./cli.nix
    # ./ddc-ci.nix
    ./display.nix
    ./network.nix
    ./nix.nix
    ./stylix.nix
    # ./usb-kvm.nix
    ./user.nix
    ./vim.nix
    ./yubikey.nix
  ];

  # TODO: Mark all partitions as noexec apart from /nix/store/
  hardware = {
    enableAllFirmware = true;
    enableRedistributableFirmware = true;
  };

  # Flake is used, it's irrelevant - copies the configuration.nix in /etc
  system.copySystemConfiguration = false;

  # Remove some default packages that come with nix
  environment.defaultPackages = [];

  programs = {
    dconf.enable = true;
    nix-ld = {
      enable = true;
      libraries = with pkgs; [
        libcap.lib # codex-acp for zed
      ];
    };
  };

  fonts.packages = with pkgs; [
    iosevka-bin
    nerd-fonts.iosevka
  ];

  nix = {
    gc = {
      automatic = true;
      dates = "weekly";
      options = "--delete-older-than 10d";
    };
    optimise = {
      automatic = true;
      dates = [ "weekly" ];
    };
  };

  services = {
    dbus.enable = true;
    fwupd.enable = true;
    pcscd.enable = true;
    upower.enable = true;
    # tuned.enable = true;

    # Better getty
    kmscon = {
      enable = lib.mkDefault true;
      config = {
        font-name = config.stylix.fonts.monospace.name;
        font-size = lib.mkForce 18;
        hwaccel = true;
        libseat = true; # Cleaner graphical/tty switch without black screen
        xkb-layout = "us,gr";
        xkb-options = "grp:alt_space_toggle,caps:escape";
      };
    };

    pipewire = {
      enable = true;
      pulse.enable = true;
      wireplumber.enable = true;
    };
  };

  # NixOS links /usr/bin/sh and /usr/bin/env during its own activation, but not
  # bash, python or python3. /bin is a symlink to /usr/bin, so linking here also
  # covers /bin/bash, /bin/python and /bin/python3. Python points at the
  # home-manager profile so it tracks the current Python environment and its
  # installed packages.
  system.activationScripts.usrBinCompat.text = ''
    mkdir -p -m 0755 /usr/bin
    ln -sfn ${pkgs.bashInteractive}/bin/bash /usr/bin/.bash.tmp
    mv -Tf /usr/bin/.bash.tmp /usr/bin/bash
    ln -sfn ${config.home-manager.users.dzervas.home.profileDirectory}/bin/python /usr/bin/.python.tmp
    mv -Tf /usr/bin/.python.tmp /usr/bin/python
    ln -sfn ${config.home-manager.users.dzervas.home.profileDirectory}/bin/python3 /usr/bin/.python3.tmp
    mv -Tf /usr/bin/.python3.tmp /usr/bin/python3
  '';
}
