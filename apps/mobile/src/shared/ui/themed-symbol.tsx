import { SymbolView } from "expo-symbols";
import { withUniwind } from "uniwind";

// A system symbol that takes its colour from a theme token: `tintColorClassName="accent-<token>"`.
// The name is not `Symbol`: that name hides the JavaScript global that the React Compiler uses.
export const ThemedSymbol = withUniwind(SymbolView);
