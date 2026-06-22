/**
 * ImageBlocker.js
 * A comprehensive script to block external images and image-based tracking
 * vectors in HTML5 emails.
 * Developed by Email 5.
 *
 * Covers:
 *  HTML elements:
 *    - <img src> and <img srcset>
 *    - <picture><source srcset>
 *    - <input type="image">
 *    - <svg><image href> and <svg><image xlink:href>
 *
 *  CSS (inline styles AND <style> blocks):
 *    - background-image: url(…) / image-set(…)
 *    - list-style-image: url(…)
 *    - border-image / border-image-source: url(…)
 *    - -webkit-mask-image / mask-image: url(…)
 *    - filter: url(…)
 *    - content: url(…)
 *    - cursor: url(…)
 *
 *  SVG sanitization:
 *    - External <image> references blocked
 *    - <script>, <animate>, <animateTransform>, <animateMotion>, <set> removed
 *    - All on* event handler attributes stripped
 *
 *  Runtime protection:
 *    - MutationObserver watches new nodes and attribute/style/content changes
 *    - Audit log exposed on window.ImageBlocker.blocked
 *    - Parent frame notified via configurable postMessage origin
 */

(function () {
    "use strict";

    // -------------------------------------------------------------------------
    // Configuration
    // -------------------------------------------------------------------------

    const CONFIG = {
        allowedDomains:    ["trustedcdn.com", "anothertrustedsource.com"],
        enablePlaceholder: true,
        placeholderImage:  "https://example.com/placeholder.png",
        parentOrigin:      "*",   // Set to the email client's origin in production (e.g. "https://mail.example.com")
    };

    // CSS properties whose values may contain image url() / image-set() references.
    // cursor is included as it can load external files via url().
    const IMAGE_STYLE_PROPS = [
        "backgroundImage",
        "listStyleImage",
        "borderImage",
        "borderImageSource",
        "webkitMaskImage",
        "maskImage",
        "filter",
        "content",
        "cursor",
    ];

    // -------------------------------------------------------------------------
    // Public API / audit log
    // -------------------------------------------------------------------------

    window.ImageBlocker = {
        blocked: [],        // { type, url, element } — readable by parent frame
        _log(type, url, element) {
            const entry = { type, url, element };
            this.blocked.push(entry);
            console.log(`[ImageBlocker] Blocked ${type}: ${url}`);
            try {
                window.parent.postMessage({ imageBlocker: true, type, url }, CONFIG.parentOrigin);
            } catch (_) {}
        },
    };

    // -------------------------------------------------------------------------
    // Domain / URL helpers
    // -------------------------------------------------------------------------

    /**
     * cid: is the standard scheme for inline email image attachments.
     * The placeholder URL is always safe as it's our own trusted replacement.
     */
    function isSafeScheme(url) {
        return (
            url.startsWith("cid:")  ||
            url === CONFIG.placeholderImage
        );
    }

    /**
     * Returns true when the URL's hostname exactly matches or is a subdomain of
     * an allowed domain. Uses URL() so percent-encoding tricks are neutralised.
     * javascript:, data:, and blob: schemes are always blocked.
     */
    function isAllowedDomain(url) {
        if (!url) return true;
        url = url.trim();
        if (isSafeScheme(url)) return true;

        if (
            url.startsWith("javascript:") ||
            url.startsWith("data:")       ||
            url.startsWith("blob:")
        ) return false;

        try {
            const host = new URL(url, document.baseURI).hostname;
            return CONFIG.allowedDomains.some(
                d => host === d || host.endsWith("." + d)
            );
        } catch (_) {
            return false;
        }
    }

    // -------------------------------------------------------------------------
    // CSS value parsing — url() and image-set()
    // -------------------------------------------------------------------------

    const CSS_URL_RE = /(?:image-set\s*\(|url\s*\()\s*["']?([^"')]+?)["']?\s*\)/gi;

    /** Extract every URL string embedded in a CSS property value. */
    function extractCssUrls(value) {
        if (!value) return [];
        const urls = [];
        let m;
        CSS_URL_RE.lastIndex = 0;
        while ((m = CSS_URL_RE.exec(value)) !== null) {
            urls.push(m[1].trim());
        }
        return urls;
    }

    /** True if any url() in the CSS value points to a blocked source. */
    function cssValueHasBlocked(value) {
        return extractCssUrls(value).some(u => !isAllowedDomain(u));
    }

    /**
     * Rewrite a CSS property value, replacing or removing blocked url() calls.
     * cursor is always reset to auto.
     * filter url() calls are surgically removed, other filter functions preserved.
     */
    function sanitizeCssValue(prop, value) {
        if (prop === "cursor") return "auto";

        if (prop === "filter") {
            return value
                .replace(/url\s*\(\s*["']?[^"')]+["']?\s*\)/gi, "")
                .trim() || "none";
        }
        if (prop === "backgroundImage" && CONFIG.enablePlaceholder) {
            return `url('${CONFIG.placeholderImage}')`;
        }
        return "none";
    }

    // -------------------------------------------------------------------------
    // Inline style processing
    // -------------------------------------------------------------------------

    function processInlineStyle(el) {
        if (!el.style) return;

        // cursor is always stripped as it can load external resources via url()
        if (el.style.cursor) {
            window.ImageBlocker._log("inline CSS cursor", el.style.cursor, el);
            el.style.cursor = "auto";
        }

        IMAGE_STYLE_PROPS.forEach(prop => {
            if (prop === "cursor") return;
            const value = el.style[prop];
            if (!value || !cssValueHasBlocked(value)) return;

            const firstBlocked = extractCssUrls(value).find(u => !isAllowedDomain(u));
            window.ImageBlocker._log(`inline CSS ${prop}`, firstBlocked, el);
            el.style[prop] = sanitizeCssValue(prop, value);
        });
    }

    // -------------------------------------------------------------------------
    // <style> block processing
    // -------------------------------------------------------------------------

    function processStyleBlock(styleEl) {
        if (!styleEl || !styleEl.textContent) return;

        const original = styleEl.textContent;
        let sanitized  = original;

        // Strip cursor property declarations as they can load external resources
        sanitized = sanitized.replace(
            /cursor\s*:[^;]+;/gi,
            (match) => {
                window.ImageBlocker._log("<style> cursor", match.trim(), styleEl);
                return "/* cursor blocked by ImageBlocker */";
            }
        );

        // Replace every url() pointing to a blocked or prohibited source.
        // isAllowedDomain() handles javascript:, data:, and blob: schemes.
        sanitized = sanitized.replace(
            /url\s*\(\s*["']?([^"')]+?)["']?\s*\)/gi,
            (match, url) => {
                url = url.trim();
                if (isAllowedDomain(url)) return match;
                window.ImageBlocker._log("<style> url()", url, styleEl);
                return CONFIG.enablePlaceholder
                    ? `url('${CONFIG.placeholderImage}')`
                    : "url('')";
            }
        );

        // Collapse any image-set() that still contains blocked urls after above pass
        sanitized = sanitized.replace(
            /image-set\s*\([^)]+\)/gi,
            (match) => {
                const urls = extractCssUrls(match);
                if (urls.every(isAllowedDomain)) return match;
                return CONFIG.enablePlaceholder
                    ? `url('${CONFIG.placeholderImage}')`
                    : "none";
            }
        );

        if (sanitized !== original) {
            styleEl.textContent = sanitized;
        }
    }

    // -------------------------------------------------------------------------
    // <img> element
    // -------------------------------------------------------------------------

    function processImg(img) {
        const src = img.getAttribute("src");
        if (src && !isAllowedDomain(src)) {
            window.ImageBlocker._log("<img src>", src, img);
            if (CONFIG.enablePlaceholder) {
                img.setAttribute("src", CONFIG.placeholderImage);
                img.alt = img.alt || "Blocked Image";
            } else {
                img.removeAttribute("src");
                img.style.display = "none";
            }
        }
        processSrcset(img, "img");
    }

    // -------------------------------------------------------------------------
    // srcset handling (shared by <img> and <source>)
    // -------------------------------------------------------------------------

    function processSrcset(el, elType) {
        const srcset = el.getAttribute("srcset");
        if (!srcset) return;

        const candidates = srcset.split(",").map(s => s.trim()).filter(Boolean);
        const cleaned    = candidates.map(candidate => {
            const parts      = candidate.split(/\s+/);
            const url        = parts[0];
            const descriptor = parts.slice(1).join(" ");

            if (isAllowedDomain(url)) return candidate;

            window.ImageBlocker._log(`<${elType}> srcset`, url, el);

            if (elType === "img" && CONFIG.enablePlaceholder) {
                return `${CONFIG.placeholderImage}${descriptor ? " " + descriptor : ""}`;
            }
            return null;
        }).filter(Boolean);

        el.setAttribute("srcset", cleaned.join(", "));
    }

    // -------------------------------------------------------------------------
    // <picture><source>
    // -------------------------------------------------------------------------

    function processSource(source) {
        const srcset = source.getAttribute("srcset");
        if (!srcset) return;

        const candidates = srcset.split(",").map(s => s.trim()).filter(Boolean);
        const cleaned    = candidates.filter(candidate => {
            const url = candidate.split(/\s+/)[0];
            if (isAllowedDomain(url)) return true;
            window.ImageBlocker._log("<source> srcset", url, source);
            return false;
        });

        if (cleaned.length === 0) {
            source.remove();
        } else {
            source.setAttribute("srcset", cleaned.join(", "));
        }
    }

    // -------------------------------------------------------------------------
    // <input type="image"> — removed as it loads an external image
    // -------------------------------------------------------------------------

    function processInputImage(input) {
        window.ImageBlocker._log("<input type=image>", input.getAttribute("src") || "", input);
        input.remove();
    }

    // -------------------------------------------------------------------------
    // SVG <image> elements
    // -------------------------------------------------------------------------

    function processSvgImage(svgImg) {
        const href = svgImg.getAttribute("href");
        if (href && !isAllowedDomain(href)) {
            window.ImageBlocker._log("<svg:image> href", href, svgImg);
            if (CONFIG.enablePlaceholder) {
                svgImg.setAttribute("href", CONFIG.placeholderImage);
            } else {
                svgImg.remove();
                return;
            }
        }

        const xlinkHref = svgImg.getAttributeNS("http://www.w3.org/1999/xlink", "href");
        if (xlinkHref && !isAllowedDomain(xlinkHref)) {
            window.ImageBlocker._log("<svg:image> xlink:href", xlinkHref, svgImg);
            if (CONFIG.enablePlaceholder) {
                svgImg.setAttributeNS("http://www.w3.org/1999/xlink", "href", CONFIG.placeholderImage);
            } else {
                svgImg.remove();
            }
        }
    }

    // -------------------------------------------------------------------------
    // SVG sanitization — strips scripts, animations, and event handlers
    // -------------------------------------------------------------------------

    const SVG_PROHIBITED_TAGS    = ["script", "animate", "animatetransform", "animatemotion", "set"];
    const PROHIBITED_EVENT_RE    = /^on/i;

    function sanitizeSvg(svgEl) {
        SVG_PROHIBITED_TAGS.forEach(tag => {
            svgEl.querySelectorAll(tag).forEach(el => {
                window.ImageBlocker._log(`<svg> <${tag}>`, tag, el);
                el.remove();
            });
        });

        svgEl.querySelectorAll("*").forEach(el => {
            Array.from(el.attributes).forEach(attr => {
                if (PROHIBITED_EVENT_RE.test(attr.name)) {
                    window.ImageBlocker._log(`<svg> event handler ${attr.name}`, attr.value, el);
                    el.removeAttribute(attr.name);
                }
            });
        });

        svgEl.querySelectorAll("image").forEach(processSvgImage);
    }

    // -------------------------------------------------------------------------
    // Full subtree scan
    // -------------------------------------------------------------------------

    function processSubtree(root) {
        const q = (root && root.querySelectorAll) ? root : document;

        q.querySelectorAll("img").forEach(processImg);
        q.querySelectorAll("picture source, source[srcset]").forEach(processSource);
        q.querySelectorAll("input[type='image']").forEach(processInputImage);
        q.querySelectorAll("svg").forEach(sanitizeSvg);
        q.querySelectorAll("image").forEach(processSvgImage);
        q.querySelectorAll("[style]").forEach(processInlineStyle);
        q.querySelectorAll("style").forEach(processStyleBlock);
    }

    // -------------------------------------------------------------------------
    // Initial pass — run immediately, then again on DOMContentLoaded
    // -------------------------------------------------------------------------

    if (document.body) {
        processSubtree(document);
    }

    document.addEventListener("DOMContentLoaded", () => processSubtree(document));

    // -------------------------------------------------------------------------
    // MutationObserver — catch dynamically added or modified content
    // -------------------------------------------------------------------------

    const observer = new MutationObserver(mutations => {
        mutations.forEach(mutation => {

            if (mutation.type === "childList") {
                mutation.addedNodes.forEach(node => {
                    if (node.nodeType !== Node.ELEMENT_NODE) return;

                    switch (node.tagName && node.tagName.toUpperCase()) {
                        case "IMG":    processImg(node);    break;
                        case "SOURCE": processSource(node); break;
                        case "INPUT":
                            if ((node.getAttribute("type") || "").toLowerCase() === "image") {
                                processInputImage(node);
                            }
                            break;
                        case "SVG":    sanitizeSvg(node);   break;
                        case "IMAGE":  processSvgImage(node); break;
                        case "STYLE":  processStyleBlock(node); break;
                        default:       processSubtree(node);
                    }
                });
            }

            if (mutation.type === "attributes") {
                const el   = mutation.target;
                const attr = mutation.attributeName;
                const tag  = el.tagName && el.tagName.toUpperCase();

                if (attr === "src") {
                    if (tag === "IMG")   processImg(el);
                    if (tag === "INPUT" && (el.getAttribute("type") || "").toLowerCase() === "image") {
                        processInputImage(el);
                    }
                }
                if (attr === "srcset") {
                    if (tag === "IMG")    processImg(el);
                    if (tag === "SOURCE") processSource(el);
                }
                if (attr === "href" && tag === "IMAGE") {
                    processSvgImage(el);
                }
                if (attr === "style") {
                    processInlineStyle(el);
                }
                if (el.closest && el.closest("svg") && PROHIBITED_EVENT_RE.test(attr)) {
                    window.ImageBlocker._log(`<svg> dynamic event handler ${attr}`, el.getAttribute(attr), el);
                    el.removeAttribute(attr);
                }
            }

            if (mutation.type === "characterData") {
                const parent = mutation.target.parentElement;
                if (parent && parent.tagName && parent.tagName.toUpperCase() === "STYLE") {
                    processStyleBlock(parent);
                }
            }
        });
    });

    function startObserver() {
        observer.observe(document.documentElement, {
            childList:      true,
            subtree:        true,
            attributes:     true,
            characterData:  true,
            attributeFilter: ["src", "srcset", "href", "style", "type"],
        });
    }

    if (document.body) {
        startObserver();
    } else {
        document.addEventListener("DOMContentLoaded", startObserver);
    }

    console.log("[ImageBlocker] Active.");

})();
