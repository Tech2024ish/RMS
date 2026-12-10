import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/layouts.css'
import App from './App'
import { ThemeProvider } from './context/AppContexts'
import { I18nProvider } from './i18n/I18nProvider'
import { LanguageSync } from './i18n/LanguageSync'
import { DataProvider } from './data/store'
import { ToastProvider } from './components/ui'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <I18nProvider>
        <ThemeProvider>
          <DataProvider>
            <LanguageSync />
            <ToastProvider>
              <App />
            </ToastProvider>
          </DataProvider>
        </ThemeProvider>
      </I18nProvider>
    </BrowserRouter>
  </StrictMode>,
)
