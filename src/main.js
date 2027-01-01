import { createApp } from 'vue'
import { registerSW } from 'virtual:pwa-register'
import './style.css'
import App from './App.vue'

// Đăng ký Service Worker cho app shell (chỉ cache HTML/JS/CSS/icon, không cache ảnh đơn thuê)
registerSW({ immediate: true })

createApp(App).mount('#app')
