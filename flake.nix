{
  description = "lorreslime dev shell";

  # Pinned so the Nix-provided Playwright browsers match the exact
  # @playwright/test version in package.json. Bump both together.
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs_24 ];
          env = {
            PLAYWRIGHT_BROWSERS_PATH = "${pkgs.playwright-driver.browsers}";
            PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
          };
          shellHook = ''
            expected="${pkgs.playwright-driver.version}"
            actual="$(node -p "require('./node_modules/@playwright/test/package.json').version" 2>/dev/null || true)"
            if [ -n "$actual" ] && [ "$actual" != "$expected" ]; then
              echo "warning: @playwright/test is $actual but Nix browsers are for $expected" >&2
            fi
          '';
        };
      });
    };
}
