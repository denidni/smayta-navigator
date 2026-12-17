import React from 'react';
import Renderer from 'react-test-renderer';
const mockNavigate=jest.fn();
let mockAccessReady=false;
jest.mock('@react-navigation/native',()=>({useNavigation:()=>({navigate:mockNavigate})}));
jest.mock('react-native-safe-area-context',()=>({useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
jest.mock('../src/contexts/AuthContext',()=>({useAuth:()=>({accessReady:mockAccessReady,accessLoading:false,managedCountry:true})}));
jest.mock('../src/contexts/LanguageContext',()=>({useLanguage:()=>({t:key=>key,language:{code:'es',native:'Español'},languages:[],setLocale:jest.fn()})}));
jest.mock('../src/utils',()=>({showActionSheet:jest.fn(),navigatorConfig:()=> '#000000',config:(_key,fallback)=>fallback}));
jest.mock('../src/utils/national-help',()=>({nationalHelpPage:()=>null}));
jest.mock('@backpackapp-io/react-native-toast',()=>({toast:{},ToastPosition:{}}));
jest.mock('@fortawesome/react-native-fontawesome',()=>({FontAwesomeIcon:()=>null}));
jest.mock('react-native-linear-gradient',()=>()=>null);
jest.mock('react-native-device-info',()=>({getVersion:()=> 'test',getBuildNumber:()=> '1'}));
jest.mock('tamagui',()=>{const React=require('react');const UI=({children,...props})=>React.createElement('ui',props,children);return{Button:Object.assign(UI,{Text:UI,Icon:UI}),Spinner:UI,Stack:UI,Text:UI,YStack:UI,XStack:UI,useTheme:()=>({})};});
const Login=require('../src/screens/LoginScreen').default;
test.each([false,true])('la entrada usa la cuenta Smayta con disponibilidad técnica %s',async ready=>{
 mockAccessReady=ready;mockNavigate.mockClear();
 let app;try{await Renderer.act(async()=>{app=Renderer.create(<Login/>);});
 const enter=app.root.findAll(node=>typeof node.props.onPress==='function').find(node=>node.findAll(child=>child.props.children==='Smayta.account.loginTitle').length>0);
 expect(enter).toBeDefined();expect(enter.props.disabled).not.toBe(true);
 await Renderer.act(async()=>enter.props.onPress());expect(mockNavigate).toHaveBeenCalledWith('SmaytaAccount');expect(mockNavigate).not.toHaveBeenCalledWith('PhoneLogin');
 }finally{if(app)await Renderer.act(async()=>app.unmount());}
});
