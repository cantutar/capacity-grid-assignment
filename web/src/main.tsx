import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from './api'
import { App } from './App'
import { applyTheme, initialTheme } from './theme'
import './styles.css'

applyTheme(initialTheme())

const queryClient = new QueryClient({
  defaultOptions: {
    // A 4xx (bad range) will not fix itself on retry; network blips might.
    queries: {
      retry: (failureCount, error) => failureCount < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
