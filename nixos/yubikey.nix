{ pkgs, ... }: {
  services = {
    # YubiKey support
    udev.packages = [
      pkgs.yubikey-personalization
      pkgs.libu2f-host
    ];

    # Disable Gnome Keyring for SSH keys,
    # conflicts with the home-manager ssh-agent service
    gnome.gcr-ssh-agent.enable = false;

    yubikey-agent.enable = true;
  };

  # ykpersonalize -u -1 -oserial-api-visible -ofast-trig
}
