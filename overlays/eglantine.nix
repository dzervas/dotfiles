# Eglantine: Switch 2 emulator forked from Eden. Built on top of the nixpkgs eden derivation.
# Sandboxed by eglantine-sandbox.nix; the real binary stays in passthru.unwrapped.
{
  lib,
  eden,
  fetchFromGitHub,
  fetchzip,
  applyPatches,
  fmt,
  httplib,
  sdl3,
  gamemode,
  qt6,
  callPackage,

  # Overridden by eglantine-dev (overlays/default.nix) to build a fork with the same recipe and sandbox.
  # Not named src: callPackage would fill that from the pkgs.src alias.
  eglantineSrc ? fetchFromGitHub {
    # tag = "build-341";
    # owner = "Djihads80";
    # repo = "Eglantine";
    tag = "build-457";
    owner = "zortos293";
    repo = "Lichii";
    hash = "sha256-g38sD4iqXDbW8xKevLyWxox1yoSdci1qlGK2AH1dK8U=";
  },
  version ? eglantineSrc.tag,
  mainProgram ? "lichii",
}: let
  # Upstream pins httplib 0.46 (cpmfile.json); nixpkgs' eden pins an older one and the latest is untested.
  httplib' = httplib.overrideAttrs (
    finalAttrs: _oldAttrs: {
      version = "0.46.0";
      src = fetchFromGitHub {
        owner = "yhirose";
        repo = "cpp-httplib";
        tag = "v${finalAttrs.version}";
        hash = "sha256-Vzr51oo344jFNwmqdtLWxClJpuCTzmnMqXyLCz8UZj4=";
      };
    }
  );

  # DOWNLOAD_ONLY CPM packages: no find_package path exists, so they're fed in via <name>_CUSTOM_DIR
  zbic = fetchFromGitHub {
    owner = "kinnay";
    repo = "zbic";
    rev = "11b08f2712264bbed731545085cbd9702096ceb7";
    hash = "sha256-pHvxa1gkUvQo6mUgmLWtj1kcu01BLdGmttZyb8ZAj/o=";
  };

  # Header-only, DOWNLOAD_ONLY since Lichii build-130 (externals/CMakeLists.txt)
  xxhash = fetchFromGitHub {
    owner = "Cyan4973";
    repo = "xxHash";
    tag = "v0.8.3";
    hash = "sha256-h6kohM+NxvQ89R9NEXZcYBG2wPOuB4mcyPfofKrx9wQ=";
  };

  # The time zone data CI downloads (cpmfile.json tzdb). nixpkgs' eden passes its own tzdb_to_nx
  # 230326, regenerated from other tz data, on which system_data_view's legacy time zone test reads
  # no zones.
  tzdb = fetchzip {
    url = "https://git.eden-emu.dev/eden-emu/tzdb_to_nx/releases/download/230326/230326.tar.gz";
    hash = "sha256-d9pC/IcarSjvab+c2kMadCBc+1KkAoe2WG1K9+YtSvo=";
  };

  # Upstream hardcodes zstd_FORCE_BUNDLED (byte-identical NUP archives), so the system zstd is never used
  zstd = fetchFromGitHub {
    owner = "facebook";
    repo = "zstd";
    rev = "33618c89e511637f8a6ef955b3501766d71feb53";
    hash = "sha256-UP99PUq8N+fmU972Jxim4f9u//T+4hRW+wuTZzWg3uI=";
  };

  unwrapped = eden.overrideAttrs (
    _finalAttrs: oldAttrs: rec {
      pname = "eglantine";
      inherit version;
      src = eglantineSrc;

      # Upstream moved to SDL3 and fmt 12
      buildInputs = builtins.filter (
        p:
        !builtins.elem (lib.getName p) [
          "sdl2-compat"
          "fmt"
          "httplib"
        ]
      ) oldAttrs.buildInputs
      ++ [
        fmt
        httplib'
        sdl3
      ];

      # Like Ubuntu's GCC (CI), nixpkgs' GCC already builds PIE. The pic hardening's extra -fPIC
      # changes inlining enough for GCC 16 to report a false -Wmaybe-uninitialized in
      # cheat_engine.cpp's make_unique, which -Werror makes fatal.
      hardeningDisable = (oldAttrs.hardeningDisable or []) ++ [ "pic" ];

      # As CI's Linux job (.github/workflows/build-check.yml): build and run every test.
      doCheck = true;
      # iidb_artwork reads and writes WebP through Qt's image format plugins.
      preCheck = (oldAttrs.preCheck or "") + ''
        export HOME=$TMPDIR QT_QPA_PLATFORM=offscreen
        export QT_PLUGIN_PATH=${qt6.qtimageformats}/${qt6.qtbase.qtPluginPrefix}''${QT_PLUGIN_PATH:+:$QT_PLUGIN_PATH}
      '';

      # CPMUtil skips cpmfile patches for <name>_CUSTOM_DIR, so apply upstream's reshade patch here
      reshade = applyPatches {
        name = "reshade-6.8.0-patched";
        src = fetchFromGitHub {
          owner = "crosire";
          repo = "reshade";
          tag = "v6.8.0";
          hash = "sha256-K6QC7CLqy8M318n9WbuqGvcRF9g9abvDD/xbr7T+nXo=";
        };
        patches = [ "${src}/.patch/reshade/0001-from-chars-fallback.patch" ];
      };

      # Set below as LICHII_*: tzdb (above) replaces nixpkgs' time zone data, and the tests build.
      cmakeFlags = builtins.filter (
        f: !lib.hasPrefix "-DYUZU_TZDB_PATH" f && !lib.hasPrefix "-DYUZU_TESTS" f
      ) oldAttrs.cmakeFlags ++ [
        # CI's Linux job builds with these; warnings fail the build there too.
        (lib.cmakeBool "ENABLE_WERROR" true)
        (lib.cmakeBool "ENABLE_LTO" false)
        (lib.cmakeBool "LICHII_TESTS" true)
        (lib.cmakeBool "LICHII_CMD" true)
        (lib.cmakeBool "USE_DISCORD_PRESENCE" false)
        # CI builds no room server; kept for this build's own use.
        (lib.cmakeBool "LICHII_ROOM" true)
        (lib.cmakeFeature "LICHII_TZDB_PATH" "${tzdb}")
        (lib.cmakeBool "LICHII_INSTALL_UDEV_RULES" true)
        # Default "custom" preset adds no -march (baseline x86-64). Desktop is Zen 3, laptop Zen 4.
        (lib.cmakeFeature "LICHII_BUILD_PRESET" "zen2")

        (lib.cmakeBool "zbic_FORCE_BUNDLED" true)
        (lib.cmakeFeature "zbic_CUSTOM_DIR" "${zbic}")
        (lib.cmakeBool "xxhash_FORCE_BUNDLED" true)
        (lib.cmakeFeature "xxhash_CUSTOM_DIR" "${xxhash}")
        (lib.cmakeFeature "zstd_CUSTOM_DIR" "${zstd}")
        (lib.cmakeBool "reshade_FORCE_BUNDLED" true)
        (lib.cmakeFeature "reshade_CUSTOM_DIR" "${reshade}")
      ];

      # nixpkgs' eden hooks reference dist/compatibility_list and 72-yuzu-input.rules, both gone upstream
      postConfigure = "";
      postInstall = "";

      # gamemode_client.h dlopens libgamemode.so by bare name; without this the request fails
      preFixup = oldAttrs.preFixup + ''
        qtWrapperArgs+=(--prefix LD_LIBRARY_PATH : ${lib.makeLibraryPath [ gamemode ]})
      '';

      meta = oldAttrs.meta // {
        description = "Switch 2 emulator derived from Eden, Yuzu and Sudachi";
        homepage = "https://github.com/Djihads80/Eglantine";
        inherit mainProgram;
        maintainers = [];
      };
    }
  );

in callPackage ./eglantine-sandbox.nix { inherit unwrapped; }
