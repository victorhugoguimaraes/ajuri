const paths: Record<string, string> = {
  settings: 'M5 7h14M5 17h14M9 4v6m6 4v6', logout: 'M10 4H5v16h5m3-12 4 4-4 4m-4-4h12',
  publish: 'M12 16V3m-5 5 5-5 5 5M4 14v7h16v-7',
  refresh: 'M20 4v5h-5M20 9a8 8 0 1 0 0 6',
  copy: 'M8 8h12v12H8zM16 4H4v12',
  search: 'M21 21l-4.4-4.4M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0', home: 'M3 10.5 12 3l9 7.5M5.5 9.5V21h13V9.5M9 21v-6h6v6', campaign: 'M4 5h16v14H4zM8 9h8M8 13h5', vote: 'M4 5h16v14H4zM8 12l2 2 5-5', wallet: 'M4 6h15a1 1 0 0 1 1 1v11H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM2 8h15M16 14h2', bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4', check: 'm5 12 4 4L19 6', arrow: 'M5 12h14m-6-6 6 6-6 6', plus: 'M12 5v14M5 12h14', external: 'M14 5h5v5M19 5l-8 8M19 14v5H5V5h5', menu: 'M4 6h16M4 12h16M4 18h16',
}
export function Icon({ name }: { name: string }) { return <svg aria-hidden="true" viewBox="0 0 24 24" className="icon"><path d={paths[name] ?? paths.home} /></svg> }
