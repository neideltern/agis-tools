export { cn } from "cn"

/** "BLADE - KATANA" -> "Blade - Katana"; keeps short codes like "SMG", "HMG", "DB" upper case. */
export function titleCase(s: string) {
  return s.toLowerCase().replace(/\b([a-z])([a-z]*)/g, (_, a: string, b: string) => {
    const w = a + b
    return /^(smg|hmg|db|cw|os|ai|ui)$/.test(w) ? w.toUpperCase() : a.toUpperCase() + b
  })
}
