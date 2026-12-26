declare const __T3CODE_BUILD_NAMESPACE__: string | undefined;

/** T3CODE_DESKTOP_NAMESPACE at bundle time; see @t3tools/shared/desktopNamespace. Dev builds ignore it. */
export const desktopBuildNamespace: string | undefined =
  typeof __T3CODE_BUILD_NAMESPACE__ === "undefined" || __T3CODE_BUILD_NAMESPACE__ === ""
    ? undefined
    : __T3CODE_BUILD_NAMESPACE__;
