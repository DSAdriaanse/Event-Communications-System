import '@/api/workOffline'      // first: it decides whether anything may be asked of the server
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import { startOutbox } from '@/lib/outbox'
import { startSite } from '@/lib/site'
import { startOfflineCopy } from '@/lib/phone'
import { startCopy } from '@/api/copy'
import { startPresence } from '@/lib/presence'
import { startFromNet } from '@/lib/fromNet'
import { fetchParts } from '@/lib/later'

startSite()
startOfflineCopy()
startCopy()
startFromNet()
// No connection: the red bar says so, a change that was refused has its own notice, and pages load again when it is back.
window.addEventListener('unhandledrejection', (e) => { if (e.reason?.status === 0) e.preventDefault(); })
startPresence()
startOutbox()   // entries left on this device go out whatever page is opened

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)
fetchParts()
