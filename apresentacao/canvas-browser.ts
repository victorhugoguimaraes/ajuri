export { useEffect, useRef, useState } from 'react'

export function useHostTheme() {
  return {
    text: { primary: '#101010' },
    bg: { editor: '#f4f4f4' },
    stroke: { primary: '#dedede' },
    fill: { tertiary: '#eaeaea' },
  }
}
