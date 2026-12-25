// iOS: plugin original, con protección frente a reasignar una cola antigua.
import BackgroundGeolocation from 'react-native-background-geolocation';
import { countryBackgroundLocation } from './background-location-routing';
export default countryBackgroundLocation(BackgroundGeolocation);
