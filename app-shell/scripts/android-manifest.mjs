import { readFileSync, writeFileSync } from 'node:fs'

// Apply after android init so local builds and CI use the same permission declarations.
const manifest = new URL('../src-tauri/gen/android/app/src/main/AndroidManifest.xml', import.meta.url)
const xml = readFileSync(manifest, 'utf8')
if (!xml.includes('<application')) throw new Error('No Android application element')
const permissions = ['RECORD_AUDIO', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION']
  .filter(name => !xml.includes('"android.permission.' + name + '"'))
  .map(name => '    <uses-permission android:name="android.permission.' + name + '" />')
if (!xml.includes('android.hardware.microphone')) {
  permissions.push('    <uses-feature android:name="android.hardware.microphone" android:required="false" />')
}
if (permissions.length) writeFileSync(manifest, xml.replace(/^[ \t]*<application/m, match => permissions.join('\n') + '\n\n' + match))
