import React, { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, NativeModules, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Env from 'react-native-config';
import BootSplash from 'react-native-bootsplash';
import { createMMKV } from 'react-native-mmkv';
import { getCountry, getLocales } from 'react-native-localize';
import { profileForCountry, profileAvailable, selectCountry, suggestCountry, validEndpoint } from '../utils/smayta-country-profile';
import { verifyApiCountry } from '../utils/smayta-country';
const preferences = createMMKV({id:'smaytago.preferences.v1'});
const words = {
 es:{title:'¿Dónde vas a usar SmaytaGo?',text:'Comprueba el país sugerido antes de continuar.',es:'España',dz:'Argelia',go:'Continuar',unavailable:'SmaytaGo todavía no está disponible en este país en esta versión.',error:'No se ha podido comprobar o guardar el país. Inténtalo otra vez.',help:'Ayuda',training:'Guías y formación'},
 en:{title:'Where will you use SmaytaGo?',text:'Check the suggested country before continuing.',es:'Spain',dz:'Algeria',go:'Continue',unavailable:'SmaytaGo is not available for this country in this version yet.',error:'Could not verify or save your country. Please try again.',help:'Help',training:'Guides and training'},
 fr:{title:'Où utiliserez-vous SmaytaGo ?',text:'Vérifiez le pays proposé avant de continuer.',es:'Espagne',dz:'Algérie',go:'Continuer',unavailable:'SmaytaGo n’est pas encore disponible pour ce pays dans cette version.',error:'Impossible de vérifier ou d’enregistrer votre pays. Réessayez.',help:'Aide',training:'Guides et formation'},
 ar:{title:'أين ستستخدم SmaytaGo؟',text:'تحقق من البلد المقترح قبل المتابعة.',es:'إسبانيا',dz:'الجزائر',go:'متابعة',unavailable:'SmaytaGo غير متاح لهذا البلد في هذا الإصدار بعد.',error:'تعذر التحقق من البلد أو حفظه. حاول مرة أخرى.',help:'المساعدة',training:'الأدلة والتدريب'}
};
type Country = 'es'|'dz';
export function SmaytaCountryGate({children}:{children:ReactNode}) {
 const [ready,setReady]=useState(false),[loaded,setLoaded]=useState(false),[country,setCountry]=useState<Country|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const locale = getLocales().map(l=>l.languageCode).find(l=>Object.keys(words).includes(l)) as keyof typeof words ?? 'en';
 const text=words[locale];
 const profile=(code:Country)=>profileForCountry(Env,code);
 const signature=(code:Country)=>JSON.stringify([code,profile(code).SMAYTA_ENTORNO,profile(code).SMAYTA_API_URL,profile(code).FLEETBASE_HOST,profile(code).SOCKETCLUSTER_HOST]);
 const activate=(code:Country)=>{selectCountry(code,locale);setReady(true);};
 useEffect(()=>{
  const saved=preferences.getString('country');
  if((saved==='es'||saved==='dz')&&profileAvailable(profile(saved))&&preferences.getString('connection')===signature(saved)){activate(saved);return;}
  // En una primera selección, el seguimiento anterior no sigue mientras se elige otro mercado.
  if(Platform.OS==='android')NativeModules.SmaytaLocation?.stop?.().catch(()=>undefined);
  setCountry(saved==='es'||saved==='dz'?saved:suggestCountry(getCountry()));setLoaded(true);
 },[]);
 useEffect(()=>{
  // BootScreen se monta después de confirmar el país: no puede destapar este selector.
  if(loaded||ready)void BootSplash.hide({fade:true}).catch(()=>undefined);
 },[loaded,ready]);
 if(ready)return children;
 if(!loaded)return <View style={styles.page}><ActivityIndicator /></View>;
 const confirm=async()=>{
  if(!country||!profileAvailable(profile(country))||busy)return;
  setBusy(true);setError(false);
  try{
   const p=profile(country);await verifyApiCountry((key:string,fallback?:unknown)=>p[key]??fallback);
   preferences.set('connection',signature(country));preferences.set('country',country);
   if(preferences.getString('country')!==country)throw Error('not saved');activate(country);
  }catch{setError(true);setBusy(false);}
 };
 const open=(path:string)=>{
  if(!country)return;const p=profile(country),testing=p.SMAYTA_ENTORNO==='pruebas';
  const web=p['SMAYTA_WEB_URL_'+locale.toUpperCase()]||p.SMAYTA_WEB_URL;
  if(validEndpoint(country,web,'web',testing))void Linking.openURL(web.replace(/\/+$/,'')+'/'+country+path);
 };
 const webLanguage=country?(profile(country)['SMAYTA_WEB_URL_'+locale.toUpperCase()]?locale:profile(country).SMAYTA_WEB_LANGUAGE):locale;
 const names:Record<string,string>={es:'Español',en:'English',fr:'Français',ar:'العربية'};
 const helpSuffix=webLanguage===locale?'':' ('+(names[webLanguage]||webLanguage)+')';
 return <View style={[styles.page,{direction:locale==='ar'?'rtl':'ltr'}]}>
  <Text style={styles.brand}>SmaytaGo</Text><Text style={styles.title}>{text.title}</Text><Text style={styles.text}>{text.text}</Text>
  {(['es','dz'] as const).map(code=><Pressable key={code} accessibilityRole="radio" aria-checked={country===code} accessibilityState={{checked:country===code}} onPress={()=>setCountry(code)} style={[styles.option,country===code&&styles.selected]}><Text style={styles.optionText}>{text[code]}</Text></Pressable>)}
  {country&&!profileAvailable(profile(country))&&<Text style={styles.text}>{text.unavailable}</Text>}
  {error&&<Text accessibilityRole="alert" style={styles.text}>{text.error}</Text>}
  <Pressable accessibilityRole="button" disabled={!country||!profileAvailable(profile(country))||busy} style={[styles.button,(!country||!profileAvailable(profile(country)))&&{opacity:0.5}]} onPress={()=>void confirm()}>{busy?<ActivityIndicator color="white"/>:<Text style={styles.buttonText}>{text.go}</Text>}</Pressable>
  {country&&validEndpoint(country,profile(country).SMAYTA_WEB_URL,'web',profile(country).SMAYTA_ENTORNO==='pruebas')&&<View style={styles.links}><Pressable accessibilityRole="link" style={styles.helpLink} onPress={()=>open('/ayuda')}><Text>{text.help}{helpSuffix}</Text></Pressable><Pressable accessibilityRole="link" style={styles.helpLink} onPress={()=>open('/ayuda/viajes/app-del-conductor')}><Text>{text.training}{helpSuffix}</Text></Pressable></View>}
 </View>;
}
const styles=StyleSheet.create({page:{flex:1,justifyContent:'center',padding:28,gap:16,backgroundColor:'#fff'},brand:{fontSize:32,fontWeight:'700',color:'#C0571A'},title:{fontSize:24,fontWeight:'700',color:'#111'},text:{fontSize:16,color:'#525252'},option:{borderWidth:1,borderColor:'#ddd',padding:18,borderRadius:12},selected:{borderWidth:2,borderColor:'#C0571A'},optionText:{fontSize:18,color:'#111'},button:{minHeight:48,backgroundColor:'#C0571A',borderRadius:24,justifyContent:'center',alignItems:'center'},buttonText:{color:'#fff',fontWeight:'600',fontSize:16},links:{flexDirection:'row',justifyContent:'space-around'},helpLink:{minHeight:44,justifyContent:'center'}});
