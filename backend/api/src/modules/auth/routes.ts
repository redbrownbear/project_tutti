import type { App, AppDeps } from '../../lib/context.js';
import { requireUser } from './middleware.js';

export function registerAuthRoutes(app: App, deps: AppDeps) {
  app.use('/auth/*', requireUser(deps));

  app.get('/auth/me', (c) => {
    const { id, uid, email, displayName, roles } = c.get('user');
    return c.json({ id, uid, email, displayName, roles });
  });
}
