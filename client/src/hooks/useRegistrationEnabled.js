import { useEffect, useState } from 'react';
import { fetchAuthOptions } from '../services/authService';

/**
 * Whether self-registration is available (it is off in packaged installs).
 * Defaults to true while loading or if the request fails; the server enforces
 * the setting either way.
 */
export function useRegistrationEnabled() {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => fetchAuthOptions())
      .then((options) => {
        if (active) setEnabled(options?.registrationEnabled !== false);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return enabled;
}
