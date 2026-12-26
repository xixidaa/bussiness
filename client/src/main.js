import { monitorAccount } from '../../shared/browser-account.js';
import { createApp } from 'vue';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import 'element-plus/dist/index.css';
import App from './App.vue';
import './styles.css';

monitorAccount();
createApp(App).use(ElementPlus, { locale: zhCn }).mount('#app');
