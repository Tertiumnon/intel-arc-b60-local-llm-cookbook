/**
 * Bun parses `.yml` imports natively at runtime, but `tsc` knows nothing about them. This declares the
 * module shape so the four statically imported config files typecheck; the value is `unknown` and each
 * consumer casts it to the shape it validates. Scoped to `.yml` so it never touches the `yaml` package.
 */
declare module "*.yml" {
  const value: unknown;
  export default value;
}