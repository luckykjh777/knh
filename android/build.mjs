import {readdirSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync, copyFileSync} from 'node:fs';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {randomBytes, createHash} from 'node:crypto';

const root=dirname(fileURLToPath(import.meta.url)), tools=resolve(root,'../.tools/android');
const jdk=(process.env.JAVA_HOME && existsSync(join(process.env.JAVA_HOME,'bin/javac.exe')))?process.env.JAVA_HOME:join(tools,'jdk',readdirSync(join(tools,'jdk')).find(x=>x.startsWith('jdk')));
const sdk=process.env.ANDROID_HOME;
const buildTools=sdk?join(sdk,'build-tools/35.0.0'):join(tools,'build-tools/android-15');
const platform=sdk?join(sdk,'platforms/android-35/android.jar'):join(tools,'platform/android-35/android.jar');
const build=join(root,'build'), release=join(root,'releases'), signing=join(tools,'signing');
for(const name of ['classes','dex','generated']){const target=join(build,name);if(!target.startsWith(root))throw Error('Invalid build path');rmSync(target,{recursive:true,force:true});}
for(const d of [build,release,signing,join(build,'classes'),join(build,'dex'),join(build,'generated')]) mkdirSync(d,{recursive:true});
const run=(binary,args,options={})=>{const r=spawnSync(binary,args,{cwd:root,stdio:'inherit',windowsHide:true,...options});if(r.error)throw r.error;if(r.status!==0)throw Error('Build tool failed: '+binary);};
const java=join(jdk,'bin/java.exe'), jar=join(jdk,'bin/jar.exe');
run(join(buildTools,'aapt2.exe'),['compile','--dir','app/src/main/res','-o',join(build,'resources.zip')]);
const indev=process.argv.includes('--indev'),manifest=join(build,'AndroidManifest.xml');
const source=readFileSync(join(root,'app/src/main/AndroidManifest.xml'),'utf8');
writeFileSync(manifest,indev?source.replace('package="org.knhcommunity.app"','package="org.knhcommunity.indev"').replace('versionName="6.0.0-beta"','versionName="0.0.0-indev"').replace('versionCode="12"','versionCode="1"').replace('android:label="KNH Community"','android:label="KNH indev"'):source);
const filename=indev?'KNH-Community-0.0.0-indev.apk':'KNH-Community-6.0.0-beta.apk';
run(join(buildTools,'aapt2.exe'),['link','-o',join(build,'unsigned.apk'),'-I',platform,'--manifest',manifest,'--java',join(build,'generated'),join(build,'resources.zip')]);
// jar normalizes ZIP entry separators; Windows aapt2 -A may preserve backslashes.
run(jar,['uf',join(build,'unsigned.apk'),'-C','app/src/main','assets']);
run(join(jdk,'bin/javac.exe'),['-encoding','UTF-8','-source','8','-target','8','-classpath',platform,'-d',join(build,'classes'),...readdirSync(join(root,'app/src/main/java/org/knhcommunity/app')).filter(n=>n.endsWith('.java')).map(n=>'app/src/main/java/org/knhcommunity/app/'+n)]);
run(jar,['cf',join(build,'classes.jar'),'-C',join(build,'classes'),'.']);
run(java,['-cp',join(buildTools,'lib/d8.jar'),'com.android.tools.r8.D8','--release','--min-api','26','--lib',platform,'--output',join(build,'dex'),join(build,'classes.jar')]);
run(jar,['uf',join(build,'unsigned.apk'),'-C',join(build,'dex'),'classes.dex']);
run(join(buildTools,'zipalign.exe'),['-f','-p','4',join(build,'unsigned.apk'),join(build,'aligned.apk')]);
const key=join(signing,'knh-release.p12'), pass=join(signing,'key-password.txt');
if(!existsSync(key)){
 if(existsSync(pass))throw Error('Signing password exists without key. Restore signing backup before rebuilding.');
 writeFileSync(pass,randomBytes(36).toString('base64'),{mode:0o600});
 run(join(jdk,'bin/keytool.exe'),['-genkeypair','-keystore',key,'-storetype','PKCS12','-alias','knh','-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=KNH Community, O=KNH, C=KR','-storepass:file',pass,'-keypass:file',pass]);
}
const apk=join(release,filename);
run(java,['-jar',join(buildTools,'lib/apksigner.jar'),'sign','--ks',key,'--ks-key-alias','knh','--ks-pass','file:'+pass,'--out',apk,join(build,'aligned.apk')]);
run(java,['-jar',join(buildTools,'lib/apksigner.jar'),'verify','--verbose',apk]);
run(join(buildTools,'zipalign.exe'),['-c','4',apk]);
writeFileSync(apk+'.sha256',createHash('sha256').update(readFileSync(apk)).digest('hex')+'  '+apk.split(/[\\/]/).at(-1)+'\n');
console.log('Signed APK: '+apk);
mkdirSync(resolve(root,'../ui/downloads'),{recursive:true});
copyFileSync(apk,resolve(root,'../ui/downloads',filename));
