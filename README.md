# SI Handyman & Home Repair website

A plain HTML, CSS and JavaScript website that collects handyman requests for Kennesaw, Cobb County and Northwest Atlanta. There is nothing to install or build.

| Folder | What it holds |
| --- | --- |
| `site/` | The website. Everything in here is public. |
| `site/assets/config.js` | The two settings: form address and Google Analytics ID |
| `backend/Code.gs` | The Google Apps Script that saves requests to your spreadsheet |
| `.github/workflows/deploy.yml` | Publishes `site/` to GitHub Pages on every change to `main` |

## Good to know

- `__SITE_URL__` in the pages is filled in with your real address when GitHub publishes. If you host the site elsewhere, replace it with your address in every file in `site/`.
- To look at the site on your computer, open `site/index.html`.
- The header and footer are repeated in each page. To change the business name or a menu item, use find and replace across `site/`.
- The ZIP code list is in two places: `site/assets/estimate.js` and `backend/Code.gs`. The service names in the form must match the list in `backend/Code.gs`.
- Photos are Creative Commons images that must stay credited on `site/credits.html`. When you have photos of your own work, swap them in and remove the credit.
