# xPerception Docs

Documentation site scaffold for the xPerception project, built with MkDocs Material and designed for GitHub Pages.

## Stack

- `MkDocs` for static site generation
- `mkdocs-material` for docs navigation, search, and theming primitives
- Custom `overrides/` templates and `docs/assets/stylesheets/extra.css` for the liquid-glass presentation layer
- GitHub Actions for Pages builds and deployment

## Local Development

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
mkdocs serve
```

## Publish

Push to the default branch and enable GitHub Pages with the GitHub Actions source. The workflow in `.github/workflows/docs.yml` builds the site and deploys it to Pages.

## Notes

- Update `site_url`, `repo_url`, and `repo_name` in `mkdocs.yml` if the repository name changes.
- Replace the starter content in `docs/` with project-specific documentation as sections mature.

