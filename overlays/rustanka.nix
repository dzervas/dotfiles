{
  fetchFromGitHub,
  installShellFiles,
  lib,
  rustPlatform,
  stdenv,
}: rustPlatform.buildRustPackage (finalAttrs: {
  pname = "rustanka";
  version = "0.4.0";

  src = fetchFromGitHub {
    owner = "grafana";
    repo = "rustanka";
    tag = "v${finalAttrs.version}";
    hash = "sha256-EK+jvSEHwJfyuAJ3Hy8/QX3hrtMyt+XOuglWwvOTP9Y=";
  };

  cargoHash = "sha256-xY6/camaPjNYdPaikV3ClSsiunASzlMmGQKvvtGYxDg=";

  # build.rs only trusts a non-placeholder Cargo version, otherwise it shells out to git.
  # Upstream's release workflow stamps the tag in the same way.
  # Done in preBuild, after cargoSetupHook compares Cargo.lock against the vendored copy.
  preBuild = ''
    sed -i 's/^version = "0.1.0"/version = "${finalAttrs.version}"/' cmds/rtk/Cargo.toml
    sed -i '/^name = "rtk"$/{n;s/^version = "0.1.0"/version = "${finalAttrs.version}"/}' Cargo.lock
  '';

  cargoBuildFlags = [
    "-p"
    "rtk"
  ];

  nativeBuildInputs = [ installShellFiles ];

  postInstall = lib.optionalString (stdenv.buildPlatform.canExecute stdenv.hostPlatform) ''
    installShellCompletion --cmd rtk \
      --bash <(COMPLETE=bash $out/bin/rtk) \
      --fish <(COMPLETE=fish $out/bin/rtk) \
      --zsh <(COMPLETE=zsh $out/bin/rtk)
  '';

  # The test suite shells out to tk/helm/kustomize and compares against them
  doCheck = false;

  meta = with lib; {
    description = "Drop-in Rust replacement for Grafana Tanka";
    homepage = "https://github.com/grafana/rustanka";
    license = licenses.mit;
    mainProgram = "rtk";
    platforms = platforms.unix;
  };
})
