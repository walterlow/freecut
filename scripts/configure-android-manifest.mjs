import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const manifestPath = resolve('android/app/src/main/AndroidManifest.xml')
const manifest = readFileSync(manifestPath, 'utf8')
const permissions = [
  'android.permission.READ_MEDIA_VIDEO',
  'android.permission.READ_MEDIA_AUDIO',
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.INTERNET',
]
const openingTag = manifest.match(/<manifest\b[^>]*>/)

if (!openingTag) {
  throw new Error(`Could not find the manifest root element in ${manifestPath}`)
}

const missingPermissions = permissions.filter(
  (permission) => !manifest.includes(`android:name="${permission}"`),
)

if (missingPermissions.length > 0) {
  const declarations = missingPermissions
    .map((permission) => `    <uses-permission android:name="${permission}" />`)
    .join('\n')
  const insertionPoint = openingTag.index + openingTag[0].length
  const updated =
    manifest.slice(0, insertionPoint) + `\n${declarations}` + manifest.slice(insertionPoint)
  writeFileSync(manifestPath, updated)
}
