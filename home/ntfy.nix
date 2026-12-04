{ config, pkgs, ... }: let
  clientConfig = (pkgs.formats.yaml { }).generate "ntfy-client.yml" {
    default-host = "https://ntfy.vpn.dzerv.art";
    # ntfy only prints messages without a command, it never notifies by itself
    default-command = ''${pkgs.libnotify}/bin/notify-send -a ntfy "''${t:-$topic}" "$m"'';
    subscribe = [
      { topic = "alerts"; }
      { topic = "forgejo"; }
      { topic = "openclaw"; }
    ];
  };
in {
  home.packages = [ pkgs.ntfy-sh ];

  xdg.configFile."ntfy/client.yml".source = clientConfig;

  # Upstream's client/ntfy-client.service, as a user unit so notify-send reaches the session
  systemd.user.services.ntfy-client = {
    Unit = {
      Description = "ntfy client";
      After = [ "graphical-session.target" ];
      PartOf = [ "graphical-session.target" ];
      X-Restart-Triggers = [ clientConfig ];
    };
    Service = {
      ExecStart = "${pkgs.ntfy-sh}/bin/ntfy subscribe --from-config";
      # Unmanaged secret: NTFY_TOKEN=tk_... (ntfy reads the token from that variable)
      EnvironmentFile = "-${config.xdg.configHome}/ntfy/env";
      Restart = "on-failure";
      RestartSec = 10;
    };
    Install.WantedBy = [ "graphical-session.target" ];
  };
}
