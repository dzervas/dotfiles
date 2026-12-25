{
  aws-lc,
  cmake,
  fetchFromGitHub,
  lib,
  pkg-config,
  python3,
  rustPlatform,
  stdenv,
  zstd,
}: rustPlatform.buildRustPackage (finalAttrs: {
  pname = "maki";
  version = "0.8.2";

  src = fetchFromGitHub {
    owner = "tontinton";
    repo = "maki";
    tag = "v${finalAttrs.version}";
    hash = "sha256-59EwRvtncYWp6+Nrx8SmRIeQkObythKeyNqMwZQ1Evs=";
  };

  # The patch replaces the built-in memory plugin's file-only backend with an
  # Atuin-backed cache/sync layer while keeping the native tool and UI.
  patches = [ ./maki/memory-atuin.patch ];

  # Vendor from the Cargo.lock in the fetched upstream source; nix-update bumps
  # this hash with the version, so no lockfile is maintained here.
  cargoHash = "sha256-+xSCB/E2GU1NodPmS6bwlKT2a3fuyubAoYMAqV4SsEI=";

  cargoBuildFlags = [
    "--package"
    "maki"
  ];

  # wasmtime installs C headers for tree-sitter's Wasm support; its CMake setup
  # hook must not try to configure maki itself.
  nativeBuildInputs = [
    cmake
    pkg-config
    python3
  ];
  # cargo's setup hook sets USE_SYSTEM for aws-lc-sys and zstd-sys.
  buildInputs = [
    aws-lc
    stdenv.cc.cc.lib
    zstd
  ];
  dontUseCmakeConfigure = true;

  # Maki's self-updater would fetch binaries outside the Nix build.
  env.MAKI_DISABLE_UPDATE = "1";

  doCheck = false;

  meta = with lib; {
    description = "AI coding agent with a native Rust TUI and Lua plugins";
    homepage = "https://maki.sh";
    license = licenses.mit;
    mainProgram = "maki";
    platforms = platforms.unix;
  };
})
