/**
 * A tag's chosen colour, only if it is a plain hex colour (#rgb, #rrggbb or #rrggbbaa).
 * Anything else gives null, so user data never ends up as arbitrary CSS. Pure.
 */
export function tagDotColour(colour: string | null | undefined): string | null {
  if (!colour) return null;
  const value = colour.trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)
    ? value
    : null;
}
