import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

console.log(
  `%c[Escala de Funcionários]%c App Version: 1.0.0 | AI Models: gemini-4-hydrogen (Primary), gemini-3.5-flash-lite (Secondary) | SDK: @google/genai v2.4.0`,
  'background: #2563eb; color: #fff; padding: 2px 6px; border-radius: 4px; font-weight: bold;',
  'color: inherit;'
);

createRoot(document.getElementById('root')!).render(<App />);
