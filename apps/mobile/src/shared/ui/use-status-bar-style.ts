import { useUniwind } from "uniwind";

/** The status bar content that is legible on the theme background. Android does not select it by itself. */
export function useStatusBarStyle() {
  const { theme } = useUniwind();

  return theme === "dark" ? "light" : "dark";
}
