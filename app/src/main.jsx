import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import { startOutbox } from '@/lib/outbox'
import { startSite } from '@/lib/site'

startSite()
startOutbox()   // entries left on this device go out whatever page is opened

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)
