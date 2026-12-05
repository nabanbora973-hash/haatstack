# Update contents

Homepage source added:
- src/components/ProductSphere.tsx
- src/components/StorefrontShowcase.tsx
- src/components/homepage-showcase.css
- src/pages/HomePage.tsx (integrates the two components)

Includes the saved security-release source and tests, not only the visual files, so an older repository is not left with missing imports or outdated checkout/CAPTCHA code.

The sanitized wrangler.toml omits the old local-only admin credential and inactive R2 binding. It does not change live Cloudflare settings.

Upload the extracted CONTENTS to the existing repository root. Keep src/, server/, public/, migrations/ and tests/ at the root; do not add a wrapper haatstack/ directory. Do not upload this ZIP itself as the source update. Existing LICENSE and historical deployment documents are not deleted by this upload.

Suggested commit message: Update security baseline and add homepage sphere and staggered showcase
