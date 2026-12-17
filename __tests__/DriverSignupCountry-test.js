jest.mock('../src/utils/pick-pdf', () => ({ pickPdf: jest.fn(), removePickedPdf: jest.fn() }));
jest.mock('../src/components/IdentityGuidedCapture', () => ({ LicenseGuidedCapture: 'GuidedLicense' }));
jest.mock('../src/utils/driving-license-pdf', () => ({ saveDrivingLicensePdf: jest.fn(), removeDrivingLicensePdf: jest.fn() }));
import React from 'react';
import Renderer from 'react-test-renderer';
let mockCountry='ES';const mockSave=jest.fn();
jest.mock('../src/utils',()=>({config:(key,fallback)=>key==='DEFAULT_COUNTRY'?mockCountry:fallback}));
jest.mock('../src/utils/localize',()=>({translate:key=>key,getLocale:()=> 'es'}));
jest.mock('../src/utils/toast',()=>({toast:{success:jest.fn(),error:jest.fn()}}));
jest.mock('../src/utils/smayta-api',()=>({smayta:{saveTransportista:(...args)=>mockSave(...args)},getSmaytaToken:()=>null,smaytaWebSignedInUrl:jest.fn()}));
jest.mock('@react-navigation/native',()=>({useNavigation:()=>({}),useFocusEffect:jest.fn()}));
jest.mock('@react-native-community/datetimepicker',()=>()=>null);
jest.mock('@fortawesome/react-native-fontawesome',()=>({FontAwesomeIcon:()=>null}));
jest.mock('tamagui',()=>{const React=require('react');const UI=({children,...props})=>React.createElement('ui',props,children);const Button=Object.assign(UI,{Text:UI});const Checkbox=Object.assign(UI,{Indicator:UI});return{Button,Checkbox,Spinner:UI,Text:UI,XStack:UI,YStack:UI};});
jest.mock('../src/components/SmaytaUi',()=>{const React=require('react');return{BigButton:props=>React.createElement('big-button',props),Card:({children})=>React.createElement('card',{},children),Chips:props=>React.createElement('chips',props),Field:props=>React.createElement('field',props),pickPhoto:jest.fn(),smaytaErrorMessage:()=> 'Error'};});
const {SignUp}=require('../src/screens/SmaytaDriverScreen');
test.each(['ES','DZ'])('el alta conserva %s y no ofrece cambiar de mercado',async(country)=>{
 mockCountry=country;mockSave.mockReset();mockSave.mockResolvedValue({country,status:'pending'});const done=jest.fn();let app;
 try{
 await Renderer.act(async()=>{app=Renderer.create(<SignUp onDone={done}/>);});
 const value=app.root.findAll(node=>node.props.testID==='smayta-driver-country').find(node=>typeof node.type==='string');expect(value.props.children).toBe('Smayta.driver.country'+country);expect(value.props.onPress).toBeUndefined();
 const chips=app.root.findAllByType('chips');expect(chips).toHaveLength(1);expect(chips[0].props.options.every(option=>!['ES','DZ'].includes(option.value))).toBe(true);
 const fields=app.root.findAllByType('field');const name=fields.find(field=>field.props.label==='Smayta.driver.fullName'),phone=fields.find(field=>field.props.label==='Smayta.account.phone');expect(phone.props.placeholder).toBe(country==='DZ'?'+213 600 000 000':'+34 600 000 000');
 await Renderer.act(async()=>{name.props.onChangeText('Ensayo ficticio');phone.props.onChangeText(country==='DZ'?'+213699000001':'+34699000001');chips[0].props.onChange('bicycle');app.root.findAll(node=>typeof node.props.onCheckedChange==='function')[0].props.onCheckedChange(true);});
 expect(app.root.findByType('big-button').props.disabled).toBe(false);
 await Renderer.act(async()=>{await app.root.findByType('big-button').props.onPress();});
 expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({country,vehicle_kind:'bicycle',accept_conditions:true}));expect(done).toHaveBeenCalledWith({country,status:'pending'});
 }finally{if(app)await Renderer.act(async()=>app.unmount());}
});
