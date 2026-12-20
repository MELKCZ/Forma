// CameraX SurfaceView may be obscured inside the Android scanner dialog.
// Render the preview in the same window as the React Native controls.
const fs=require('node:fs'),path=require('node:path');
const base=path.dirname(require.resolve('expo-camera/package.json',{paths:[path.join(__dirname,'../apps/mobile')]}));
const file=path.join(base,'android/src/main/java/expo/modules/camera/ExpoCameraView.kt');
const src=fs.readFileSync(file,'utf8');
const anchor='private var previewView = PreviewView(context).apply {';
const mode='implementationMode = PreviewView.ImplementationMode.COMPATIBLE';
if(!src.includes(anchor))throw Error('Check expo-camera PreviewView after upgrade');
if(!src.includes(mode))fs.writeFileSync(file,src.replace(anchor,anchor+'\n    '+mode));
