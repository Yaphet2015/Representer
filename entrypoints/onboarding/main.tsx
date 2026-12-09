import ReactDOM from 'react-dom/client';
import '@/assets/tailwind.css';
import { LangProvider } from '@/components/i18n';
import { OnboardingApp } from '@/components/onboarding/OnboardingApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <LangProvider><OnboardingApp /></LangProvider>,
);
