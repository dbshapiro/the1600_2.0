/** Curated Google Fonts offered in the Appearance editor. */
export const FONT_CHOICES = {
  serif: [
    "Playfair Display",
    "Source Serif 4",
    "Libre Baskerville",
    "Merriweather",
    "Lora",
    "EB Garamond",
    "Crimson Pro",
    "Cormorant Garamond",
    "Newsreader",
    "Old Standard TT",
    "PT Serif",
    "Noto Serif",
    "Bodoni Moda",
    "DM Serif Display",
    "Fraunces",
  ],
  sans: [
    "Inter",
    "Roboto",
    "Open Sans",
    "Lato",
    "Montserrat",
    "Source Sans 3",
    "Work Sans",
    "IBM Plex Sans",
    "Libre Franklin",
    "Archivo",
    "Oswald",
    "Raleway",
    "Nunito Sans",
  ],
} as const;

export const ALL_FONTS: string[] = [...FONT_CHOICES.serif, ...FONT_CHOICES.sans];
