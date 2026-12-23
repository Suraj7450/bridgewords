# BridgeWords

One clever connecting word, two distant ideas. A five-round semantic word game created for [Pollinations Quest #23936](https://github.com/pollinations/pollinations/issues/23936).

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

## Play

Open the HTTPS static app, or run `python3 -m http.server 8000` and visit `http://localhost:8000`. No build, package installation or server-side API key is needed.

**Practice**: five fixed puzzles, four word choices, two guesses per round. Affinities are authored fixture values for learning the scoring rule. These are not model output, and practice sends no API requests.

**Live game**: connect with Pollinations Pay, select Quest balance only on the consent page, then submit a bridge word or short phrase (up to 40 characters). You get two scored guesses per round and keep your best score. A round can advance after one valid guess. Switching mode resets progress. Finish five rounds to compare your total (out of 500).

The browser checks the current public model catalog before each live guess. Only `openai/text-embedding-3-small` is permitted, and only when explicitly `paid_only: false`, text input/embedding output and `/v1/embeddings` are confirmed. The browser sends one batched POST with [left anchor, guess, right anchor] and float encoding. It validates the three indexed nonzero vectors, computes cosine similarity to each anchor, and calculates bridge strength as 100 × harmonic mean of the nonnegative affinities (rounded). This rewards semantic balance. It is a game score, not factual accuracy or a probability.

No paid-only fallback, automatic retry or background generation. Failed requests do not record a game score; a request sent to Pollinations may still use balance. Users authorize their own balance. Quest-eligible does not mean zero-cost or unlimited; the consent screen controls the authorized balance bucket, and the app does not independently read account/balance permissions. Choose Quest only.

## Sign-in

[Pollinations Pay docs](https://github.com/pollinations/pollinations/blob/main/BRING_YOUR_OWN_POLLEN.md): browser OAuth authorization code + PKCE, current HTTPS origin/path callback, state validation, no app key or developer markup, one specific embedding-model restriction, proposed $1 budget and seven-day expiry. OAuth state and the scoped user key are held in the current tab's sessionStorage and removed on logout or after expiry. No secrets in source, URL, analytics or local storage. No other backend; no third-party script dependencies.

The sign-in scopes request no profile, key management or account admin permissions. Disconnect removes the browser's local key; users can revoke their key at the Pollinations dashboard.

## Verify and publish

- Current public catalog: https://gen.pollinations.ai/v1/models
- API reference: https://gen.pollinations.ai/docs (`POST /v1/embeddings`)
- Official SDK and embeddings batch test: https://github.com/pollinations/pollinations/blob/main/packages/sdk/src/client.ts and https://github.com/pollinations/pollinations/blob/main/gen.pollinations.ai/test/embeddings/embeddings.test.ts
- `tests.py`: Python Playwright against real Chromium, all external requests intercepted. Run `python3 tests.py` with an installed Playwright Chromium, or set `TEST_CHROMIUM=/path/to/chromium`.
- 31 browser checks passed. Full evidence in `verification.txt`. Desktop/mobile screenshots show a real practice round, labeled authored values; the API flows were tested with mocks only. Actual hosted OAuth consent and live model output not verified, no real key or API credit used.

After owner authorization, create a new public repository under @Suraj7450 (after quest opening on 22 Dec 2026), publish the source with HTTPS static hosting, verify the deployed page and consent flow without authorizing a key or spending, and submit the official [app submission form](https://github.com/pollinations/pollinations/issues/new?template=app-submission.yml) with Quest #23936, actual app/repo URL and actual screenshot. $3 Quest credit is conditional on official catalog acceptance.
