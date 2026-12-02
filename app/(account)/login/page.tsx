import { resolvePublicAccess } from '@/lib/public-access';
import { PublicChrome } from '@/components/site/public-chrome';
import LoginForm from './login-form';

export default async function LoginPage() {
  const access = await resolvePublicAccess();
  return <PublicChrome initialUser={null}><LoginForm denied={access === 'denied'} /></PublicChrome>;
}
