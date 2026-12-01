/** Tokens tomados del sistema de diseño de referencia (Google Stitch, candidato; Q-14 sin aprobar). */
const forms = require("@tailwindcss/forms");
module.exports = {
  content: ["./index.html", "./src/**/*.js"],
  darkMode: "class",
  theme: { extend: {
  "colors": {
    "brand-navy": "#021943",
    "on-brand-navy": "#FCFEFE",
    "brand-gold": "#FFD701",
    "on-brand-gold": "#021943",
    "brand-white": "#FCFEFE",
    "primary-10": "#021943",
    "primary-20": "#1C2F59",
    "primary-30": "#334671",
    "primary-90": "#D9E2FF",
    "primary-95": "#EEF0FF",
    "secondary-90": "#FFE16D",
    "secondary-95": "#FFF0C2",
    "light-primary": "#021943",
    "light-on-primary": "#FCFEFE",
    "light-primary-container": "#D9E2FF",
    "light-on-primary-container": "#021943",
    "light-secondary": "#705D00",
    "light-on-secondary": "#FFFFFF",
    "light-secondary-container": "#FFE16D",
    "light-on-secondary-container": "#221B00",
    "light-tertiary": "#334671",
    "light-on-tertiary": "#FFFFFF",
    "light-tertiary-container": "#EEF0FF",
    "light-on-tertiary-container": "#021943",
    "light-background": "#FBF8FD",
    "light-on-background": "#1B1B1F",
    "light-surface": "#FBF8FD",
    "light-surface-dim": "#DBD9DD",
    "light-surface-bright": "#FCFEFE",
    "light-surface-container-lowest": "#FFFFFF",
    "light-surface-container-low": "#F5F3F7",
    "light-surface-container": "#EFEDF1",
    "light-surface-container-high": "#E9E7EC",
    "light-surface-container-highest": "#E3E2E6",
    "light-on-surface": "#1B1B1F",
    "light-surface-variant": "#E1E2EC",
    "light-on-surface-variant": "#44464F",
    "light-outline": "#757780",
    "light-outline-variant": "#C5C6D0",
    "light-inverse-surface": "#021943",
    "light-inverse-on-surface": "#FCFEFE",
    "light-inverse-primary": "#FFD701",
    "light-error": "#BA1A1A",
    "light-on-error": "#FFFFFF",
    "light-error-container": "#FFDAD5",
    "light-on-error-container": "#930009",
    "light-success": "#006D30",
    "light-on-success": "#FFFFFF",
    "light-success-container": "#95F8A7",
    "light-on-success-container": "#00210A",
    "light-warning": "#9B4500",
    "light-on-warning": "#FFFFFF",
    "light-warning-container": "#FFDBCA",
    "light-on-warning-container": "#331200",
    "dark-primary": "#B3C6F9",
    "dark-on-primary": "#021943",
    "dark-primary-container": "#1C2F59",
    "dark-on-primary-container": "#D9E2FF",
    "dark-secondary": "#FFD701",
    "dark-on-secondary": "#021943",
    "dark-secondary-container": "#544600",
    "dark-on-secondary-container": "#FFE16D",
    "dark-tertiary": "#98AADC",
    "dark-on-tertiary": "#021943",
    "dark-tertiary-container": "#334671",
    "dark-on-tertiary-container": "#EEF0FF",
    "dark-background": "#121316",
    "dark-on-background": "#E3E2E6",
    "dark-surface": "#121316",
    "dark-surface-dim": "#121316",
    "dark-surface-bright": "#39393C",
    "dark-surface-container-lowest": "#0D0E11",
    "dark-surface-container-low": "#1B1B1F",
    "dark-surface-container": "#1F1F23",
    "dark-surface-container-high": "#292A2D",
    "dark-surface-container-highest": "#343438",
    "dark-on-surface": "#E3E2E6",
    "dark-surface-variant": "#44464F",
    "dark-on-surface-variant": "#C5C6D0",
    "dark-outline": "#8F9099",
    "dark-outline-variant": "#44464F",
    "dark-inverse-surface": "#E3E2E6",
    "dark-inverse-on-surface": "#1B1B1F",
    "dark-inverse-primary": "#021943",
    "dark-error": "#FFB4AB",
    "dark-on-error": "#690004",
    "dark-error-container": "#930009",
    "dark-on-error-container": "#FFDAD5",
    "dark-success": "#79DB8D",
    "dark-on-success": "#003916",
    "dark-success-container": "#005323",
    "dark-on-success-container": "#95F8A7",
    "dark-warning": "#FFB68E",
    "dark-on-warning": "#532200",
    "dark-warning-container": "#763300",
    "dark-on-warning-container": "#FFDBCA"
  },
  "borderRadius": {
    "sm": "4px",
    "DEFAULT": "8px",
    "md": "12px",
    "lg": "16px",
    "xl": "20px",
    "full": "9999px"
  },
  "spacing": {
    "gutter-xs": "4px",
    "gutter-sm": "8px",
    "gutter-md": "16px",
    "gutter-lg": "24px",
    "gutter-xl": "32px",
    "section": "40px",
    "page-margin": "16px"
  },
  "fontFamily": {
    "display": [
      "\"Red Hat Display\"",
      "sans-serif"
    ],
    "headline": [
      "\"Red Hat Display\"",
      "sans-serif"
    ],
    "title": [
      "\"Instrument Sans\"",
      "sans-serif"
    ],
    "body": [
      "\"Instrument Sans\"",
      "sans-serif"
    ],
    "label": [
      "\"Instrument Sans\"",
      "sans-serif"
    ],
    "mono": [
      "\"Red Hat Mono\"",
      "monospace"
    ]
  },
  "fontSize": {
    "display-lg": [
      "40px",
      {
        "lineHeight": "46px",
        "letterSpacing": "-0.5px",
        "fontWeight": "800"
      }
    ],
    "display-lg-mobile": [
      "28px",
      {
        "lineHeight": "34px",
        "letterSpacing": "-0.25px",
        "fontWeight": "800"
      }
    ],
    "headline-lg": [
      "28px",
      {
        "lineHeight": "34px",
        "letterSpacing": "-0.25px",
        "fontWeight": "700"
      }
    ],
    "headline-md": [
      "22px",
      {
        "lineHeight": "28px",
        "letterSpacing": "0px",
        "fontWeight": "700"
      }
    ],
    "headline-sm": [
      "18px",
      {
        "lineHeight": "24px",
        "letterSpacing": "0px",
        "fontWeight": "700"
      }
    ],
    "title-lg": [
      "18px",
      {
        "lineHeight": "24px",
        "letterSpacing": "0px",
        "fontWeight": "600"
      }
    ],
    "title-md": [
      "16px",
      {
        "lineHeight": "22px",
        "letterSpacing": "0px",
        "fontWeight": "600"
      }
    ],
    "body-lg": [
      "16px",
      {
        "lineHeight": "24px",
        "letterSpacing": "0px",
        "fontWeight": "400"
      }
    ],
    "body-md": [
      "14px",
      {
        "lineHeight": "20px",
        "letterSpacing": "0px",
        "fontWeight": "400"
      }
    ],
    "label-lg": [
      "14px",
      {
        "lineHeight": "20px",
        "letterSpacing": "0.1px",
        "fontWeight": "600"
      }
    ],
    "label-md": [
      "12px",
      {
        "lineHeight": "16px",
        "letterSpacing": "0.2px",
        "fontWeight": "600"
      }
    ],
    "label-sm": [
      "12px",
      {
        "lineHeight": "16px",
        "letterSpacing": "0.2px",
        "fontWeight": "500"
      }
    ],
    "mono-lg": [
      "28px",
      {
        "lineHeight": "32px",
        "letterSpacing": "-0.5px",
        "fontWeight": "700"
      }
    ],
    "mono-md": [
      "14px",
      {
        "lineHeight": "20px",
        "letterSpacing": "0px",
        "fontWeight": "600"
      }
    ],
    "mono-sm": [
      "12px",
      {
        "lineHeight": "16px",
        "letterSpacing": "0px",
        "fontWeight": "500"
      }
    ]
  },
  "transitionDuration": {
    "state-change": "100ms",
    "surface-enter": "220ms",
    "surface-exit": "150ms"
  },
  "transitionDelay": {
    "state-change": "0ms",
    "surface-enter": "0ms",
    "surface-exit": "0ms"
  },
  "transitionTimingFunction": {
    "state-change": "ease-out",
    "surface-enter": "cubic-bezier(0.2, 0, 0, 1)",
    "surface-exit": "cubic-bezier(0.3, 0, 1, 1)"
  }
} },
  plugins: [forms],
};
