_: {
  imports = [ ./nvidia-booted-userspace.nix ];

  services.xserver.videoDrivers = [ "nvidia" ];

  # Baloons the initrd image
  # boot.initrd.kernelModules = [ "nvidia" ];

  hardware.nvidia = {
    modesetting.enable = true;
    powerManagement = {
      enable = true;
      finegrained = false;
      kernelSuspendNotifier = true;
    };
    open = true;
    nvidiaSettings = true;
  };

  # Chromium's GPU sandbox allows this manifest under /etc, not /run/opengl-driver.
  environment.etc."vulkan/icd.d/nvidia_icd.json".source = "/run/opengl-driver/share/vulkan/icd.d/nvidia_icd.json";

  hardware.nvidia-container-toolkit.enable = true;
}
