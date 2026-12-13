/**
 * Plain constants the player's core needs at run time, kept out of bundle.ts: that module builds the whole zod schema of a bundle at load, and a build cannot drop
 * those calls, so importing one constant from it put the unused schema into the player (ADR 0024 keeps the core small). The package index exports both.
 */

/** The closed colour palette of the stage (ADR 0019). A bundle names colours; the theme owns the hex values. */
export const COLOR_NAMES = ["blue", "yellow", "green", "red", "purple"] as const;

/** The pinned legacy spec version (see SPEC_VERSIONS in bundle.ts). */
export const LEGACY_SPEC_VERSION = "1.0.0";
