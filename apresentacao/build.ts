import { join } from 'node:path'

const folder = import.meta.dir
const source = await Bun.file(join(folder, 'apresentacao-ajuri.canvas.tsx')).text()
const licenseEnd = source.indexOf('*/')
if (!source.startsWith('/* Rethink Sans') || licenseEnd === -1) {
  throw new Error('A licença da fonte deve acompanhar o HTML.')
}

const result = await Bun.build({
  entrypoints: [join(folder, 'browser.ts')],
  target: 'browser',
  format: 'iife',
  minify: true,
  env: 'disable',
  define: { 'process.env.NODE_ENV': '"production"' },
  tsconfig: join(folder, '..', 'tsconfig.app.json'),
  plugins: [{
    name: 'canvas-browser',
    setup(build) {
      build.onResolve({ filter: /^cursor\/canvas$/ }, () => ({
        path: join(folder, 'canvas-browser.ts'),
      }))
    },
  }],
})

const script = (await result.outputs[0].text()).replace(/<\/script/gi, '<\\/script')
const license = source.slice(2, licenseEnd).replace(/-{2,}/g, line => '='.repeat(line.length))
await Bun.write(join(folder, 'Ajuri.html'), `<!doctype html>
<!--${license}-->
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Apresentação do Ajuri</title>
  <style>body{margin:0}</style>
</head>
<body>
  <div id="root"></div>
  <script>${script}</script>
</body>
</html>
`)
