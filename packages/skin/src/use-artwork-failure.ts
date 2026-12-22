import { useMemo, useState } from 'react';
import { recordArtworkFailure, resetArtworkFailures, type ArtworkAvailability, type ArtworkFailures } from './artwork-failure';
import { VOCABULARY, type Ctx, type Env } from './vocabulary';

/** A box's conditional image siblings share availability without mounting a fallback view. */
export function useArtworkAvailability(bindings: readonly string[] | undefined, ctx: Ctx, env: Env, parent?: ArtworkAvailability): ArtworkAvailability | undefined {
  const local = useMemo(() => parent && bindings ? bindings.filter(binding => !parent.owns(binding)) : bindings, [bindings, parent]);
  const key = local?.length ? JSON.stringify([ctx.searchSection?.id, ...local.map(binding => VOCABULARY[binding]!(ctx, env))]) : undefined;
  const request = useMemo(() => key === undefined ? undefined : { key }, [key, bindings]);
  const [stored, setStored] = useState<ArtworkFailures>({ request, urls: [] });
  const failures = resetArtworkFailures(stored, request);
  if (failures !== stored) setStored(failures);
  return useMemo(() => {
    if (!local || !request) return parent;
    return {
      owns: binding => local.includes(binding) || !!parent?.owns(binding),
      missing: (binding, url) => local.includes(binding) ? failures.urls.includes(url) : !!parent?.missing(binding, url),
      fail: (binding, url) => {
        if (local.includes(binding)) setStored(previous => recordArtworkFailure(previous, request, url));
        else parent?.fail(binding, url);
      },
    };
  }, [local, failures, request, parent]);
}
