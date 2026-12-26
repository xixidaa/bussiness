import { mobileHome, preferredView } from '../../shared/web-view.js';

if (mobileHome(location, navigator.userAgent, preferredView(), import.meta.env.VITE_MOBILE_AUTO !== '0')) {
  location.replace('/m/');
} else {
  import('./main.js');
}
