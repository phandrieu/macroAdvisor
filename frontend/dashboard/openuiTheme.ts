// Thème OpenUI aligné sur l'application (mêmes surfaces graphite, même accent, mêmes polices) :
// partagé par le widget agent du Desk et par la vue Assistant. Les deux sont chargés à la demande.
// Attention au vocabulaire d'OpenUI : `foreground` est la surface des cartes (pas la couleur du texte),
// `textAccentPrimary` le texte posé sur l'accent. Les voiles (sunk, elevated…) gardent les valeurs d'OpenUI.
import { createTheme } from '@openuidev/react-ui';

export const deskTheme = createTheme({
  background: 'transparent',
  foreground: '#13171a',
  popoverBackground: '#171c1f',
  chatUserResponseBg: '#1b2124',
  chatUserResponseText: '#e8ecec',
  borderDefault: '#232a2e',
  borderInteractive: '#2f373c',
  textNeutralPrimary: '#e8ecec',
  textNeutralSecondary: '#97a3a7',
  textNeutralTertiary: '#6b777c',
  textNeutralLink: '#86c9cc',
  textBrand: '#86c9cc',
  textAccentPrimary: '#0b1516',
  interactiveAccentDefault: '#86c9cc',
  interactiveAccentHover: '#9ad4d6',
  interactiveAccentPressed: '#86c9cc',
  fontBody: '"Geist Variable", system-ui, sans-serif',
  fontHeading: '"Geist Variable", system-ui, sans-serif',
  fontLabel: '"Geist Variable", system-ui, sans-serif',
  fontNumbers: '"Geist Mono Variable", ui-monospace, monospace',
  fontCode: '"Geist Mono Variable", ui-monospace, monospace',
});
