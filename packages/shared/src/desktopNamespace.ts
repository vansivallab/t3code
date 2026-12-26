/**
 * A desktop build namespace (T3CODE_DESKTOP_NAMESPACE at build time) gives a build its own app
 * identity and state: "vansi" builds "T3 Code (Vansi)" with app ID com.t3tools.t3code.vansi, T3 home
 * ~/.t3-vansi, Electron userData t3code-vansi, and Keychain item "t3code-vansi Safe Storage", so it
 * runs beside the official app without sharing anything.
 */
const DESKTOP_NAMESPACE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

// These collide with official identities: "T3 Code (Beta)" / "(Nightly)" / "(Dev)" app names,
// the "t3code-v2" / "t3code-dev" / "T3 Code (Alpha)" profiles, and the Linux Development entry.
const RESERVED_DESKTOP_NAMESPACES: ReadonlySet<string> = new Set([
  "alpha",
  "beta",
  "dev",
  "development",
  "nightly",
  "v2",
]);

/** Empty means no namespace; anything else must be lowercase letters, digits, and inner hyphens. */
export function parseDesktopNamespace(raw: string | undefined): string | undefined {
  const value = raw?.trim() ?? "";
  if (value.length === 0) return undefined;
  if (!DESKTOP_NAMESPACE_PATTERN.test(value)) {
    throw new Error(
      `Invalid desktop namespace "${value}": use 1-32 lowercase letters, digits, or hyphens.`,
    );
  }
  if (RESERVED_DESKTOP_NAMESPACES.has(value)) {
    throw new Error(`Desktop namespace "${value}" is reserved for an official build.`);
  }
  return value;
}

/** "vansi" -> "Vansi", "my-fork" -> "My Fork". */
export function desktopNamespaceLabel(namespace: string): string {
  return namespace
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/** Appends the namespace to a name or path segment: ("t3code", "vansi") -> "t3code-vansi". */
export function withDesktopNamespace(
  name: string,
  namespace: string | undefined,
  separator = "-",
): string {
  return namespace === undefined ? name : `${name}${separator}${namespace}`;
}
