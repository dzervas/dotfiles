{
  lib,
  nix,
  nixfmt,
  python3,
  tree-sitter,
  tree-sitter-grammars,
  writeShellApplication,
  writeText,
}: let
  # The formatter is a single python file in this repo
  compactNixPy = writeText "compact_nix.py" (builtins.readFile ./compact-nix.py);
  # Generate the upstream Python binding from the nixpkgs grammar source.
  # The nixpkgs Python wrapper also builds a config API that compact-nix never uses.
  grammar = tree-sitter-grammars.tree-sitter-nix;
  python = python3.withPackages (ps: [
    ps.tree-sitter
    (ps.buildPythonPackage {
      inherit (grammar) pname version src;
      pyproject = true;
      nativeBuildInputs = [ tree-sitter ];
      postPatch = ''
        tree-sitter init
      '';
      build-system = [
        ps.setuptools
        ps.wheel
      ];
      pythonImportsCheck = [ "tree_sitter_nix" ];
    })
  ]);
in writeShellApplication {
  name = "compact-nix";

  # The script spawns nixfmt and nix-instantiate, so they must be on its PATH
  runtimeInputs = [
    nix
    nixfmt
  ];

  text = ''exec ${python}/bin/python3 ${compactNixPy} "$@"'';

  meta = with lib; {
    description = "Nix formatter: nixfmt followed by a compact-style pass";
    homepage = "https://github.com/NixOS/nixfmt";
    license = licenses.mit;
    mainProgram = "compact-nix";
    platforms = platforms.unix;
  };
}
