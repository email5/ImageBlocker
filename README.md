# ImageBlocker.js

**ImageBlocker.js** is a lightweight client-side enforcement script for HTML5 emails. It blocks external images and image-based tracking vectors across HTML, CSS, SVG, and dynamically inserted content.

HTML5 emails can trigger automatic image requests through multiple paths, including `<img>`, `srcset`, CSS `url()`, SVG `<image>`, and image-based form controls. These requests can expose user metadata such as IP address, user agent, timing, and interaction context. ImageBlocker.js helps email clients enforce trusted image-loading rules at runtime.

Developed by **Email 5** as part of the **Open Email Standards** security layer.

---

## Features

### Image Blocking

- Blocks untrusted sources in:
  - `<img src>`
  - `<img srcset>`
  - `<picture><source srcset>`
  - `<svg><image href>`
  - `<svg><image xlink:href>`

### CSS Image Protection

Sanitizes image-loading CSS properties in inline styles and `<style>` blocks:

- `background-image`
- `image-set`
- `list-style-image`
- `border-image`
- `border-image-source`
- `mask-image`
- `-webkit-mask-image`
- `filter`
- `content`
- `cursor`

### Form and SVG Safety

- Removes `<input type="image">` elements
- Removes unsafe SVG elements such as `<script>`, `<animate>`, `<animateTransform>`, `<animateMotion>`, and `<set>`
- Strips SVG `on*` event handler attributes

### Runtime Protection

- Uses `MutationObserver` to monitor dynamically added or modified content
- Supports optional placeholder replacement for blocked images
- Maintains an audit log at `window.ImageBlocker.blocked`
- Can notify a parent frame through configurable `postMessage`

---

## Requirements and Compatibility

ImageBlocker.js requires a JavaScript-enabled rendering environment with support for:

- `querySelectorAll`
- `MutationObserver`
- `URL`
- standard DOM APIs

It is intended for controlled HTML5 email rendering environments, especially sandboxed iframe-based clients. It is not designed for legacy email clients that strip JavaScript or render only traditional `text/html` email.

---

## Configuration

Edit the `CONFIG` object inside the script:

```javascript
const CONFIG = {
  allowedDomains: ["trustedcdn.com", "anothertrustedsource.com"],
  enablePlaceholder: true,
  placeholderImage: "https://example.com/placeholder.png",
  parentOrigin: "*"
};
```

### Options

| Option | Description |
| --- | --- |
| `allowedDomains` | Domains allowed to load external images. Subdomains are also allowed. |
| `enablePlaceholder` | Replaces blocked images with a placeholder instead of removing them. |
| `placeholderImage` | Placeholder image URL used when replacement is enabled. |
| `parentOrigin` | Target origin for `postMessage` notifications. Use a specific origin in production. |

---

## Usage

Include the script inside the controlled email rendering context:

```html
<script src="ImageBlocker.js"></script>
```

### Example: iframe-based rendering

```html
<iframe
  sandbox="allow-scripts"
  srcdoc='
    <!doctype html>
    <html>
      <head>
        <script src="ImageBlocker.js"></script>
      </head>
      <body>
        <img src="https://untrusted.example/tracker.png" alt="Example">
      </body>
    </html>
  '>
</iframe>
```

In production, the email client should inject ImageBlocker.js into the sandboxed rendering environment before or during email rendering.

---

## How It Works

ImageBlocker.js performs an initial scan of the email document, then continues monitoring runtime changes.

It checks image-loading vectors against the configured trusted domains. If a source is not trusted, the script either removes it, replaces it with a placeholder, or neutralizes the relevant CSS/SVG reference.

Blocked events are stored in:

```javascript
window.ImageBlocker.blocked
```

Each entry contains:

```javascript
{
  type: "blocked-vector-type",
  url: "blocked-url",
  element: HTMLElement
}
```

---

## Security Notes

ImageBlocker.js is a runtime protection layer. It should be used alongside server-side or pre-render sanitization.

Recommended complementary protections include:

- HTML validation
- CSS sanitization
- trusted-domain allowlists
- sandboxed iframe rendering
- strict handling of scripts, links, forms, and downloads

---

## Part of Open Email Standards

ImageBlocker.js is part of the Email 5 client-side enforcement layer, alongside:

- RedirectBlocker.js
- DownloadBlocker.js
- SecureLink.js

---

## Version

Current release: `v1.0`

---

## Contributing

Contributions are welcome.

To contribute:

1. Fork the repository.
2. Create a new branch.
3. Submit a pull request with a clear description of the change.

---

## License

This project is licensed under the **MIT License**.
