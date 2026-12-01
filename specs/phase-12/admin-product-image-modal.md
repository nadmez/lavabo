# Admin Product Add and Edit Image Modal with Optional 1:1 Cropper

## Summary

Replaces the inline file and URL inputs in the admin product editor (`AdminProductForm`) with an accessible wide modal dialog (`Görsel ekle` / `Görseli düzenle`) that loads images from either the local drive or a remote URL, displays a large preview on the left with optional `1:1` pan-and-zoom cropping, places source/crop controls on the right and action controls at the bottom, and saves the resulting `.webp`, `.png`, `.jpg`, or `.jpeg` image to disk with a unique filename.

## Scope

Covers `src/components/admin/AdminImageModal.js` (new component) and `src/components/admin/AdminProductForm.js` (used on both `/admin/urunler/yeni` create mode and `/admin/urunler/:id` edit mode), exercised through Vitest + Testing Library component tests in `src/pages/admin/admin-product-editor.test.js` and `src/components/admin/admin-image-modal.test.js`. Split from Phase 12 alongside `specs/phase-12/admin-image-api.md`.

## Acceptance criteria

- `AdminProductForm` must not render the legacy inline `data-testid="admin-product-upload"` input, `data-testid="admin-product-image-url"` input, or `URL ekle` button on the product form itself.
- `AdminProductForm` must render a `Görsel ekle` button (`data-testid="admin-product-add-image"`) containing an `svg` icon inside the `Görseller` section on both `/admin/urunler/yeni` and `/admin/urunler/:id`.
- When the product has a non-empty derived slug (`toKebabSlug(form.slug || form.name)`), clicking `Görsel ekle` must open a `role="dialog"` (`data-testid="admin-image-modal"`) with the heading `Görsel ekle` and an empty preview state.
- Each existing product image tile (`data-testid="admin-product-image"`) must keep its `group relative` wrapper and its hover overlay (`absolute inset-0 flex items-center justify-center ... opacity-0 group-hover:opacity-100`) containing the centered `Sil` button (`aria-label="Sil"` with the `lucide-trash-2` `svg` icon).
- Clicking the hover overlay of an existing product image tile (outside the `Sil` button) must open `data-testid="admin-image-modal"` (`role="dialog"`) with the heading `Görseli düzenle` and preload that tile's image into the preview pane.
- Clicking the `Sil` button inside an existing product image tile's hover overlay must remove that image from the product form's `Görseller` list and must not open any `role="dialog"`.
- Inside `data-testid="admin-image-modal"`, the layout must render three distinct regions: a large left-hand preview pane (`data-testid="admin-image-preview-pane"`), a right-hand configuration pane (`data-testid="admin-image-config-pane"`), and a bottom action bar (`data-testid="admin-image-modal-footer"`).
- When `Görsel ekle` opens in add mode before an image is chosen, `data-testid="admin-image-preview-pane"` must show placeholder helper text and must not render `data-testid="admin-image-preview"`.
- `data-testid="admin-image-config-pane"` must render a local file input (`data-testid="admin-image-file-input"`, `type="file"`, `accept=".webp,.png,.jpg,.jpeg,image/webp,image/png,image/jpeg"`) for choosing an image from the local drive.
- `data-testid="admin-image-config-pane"` must render a URL text input (`data-testid="admin-image-url-input"`) and a `URL'den yükle` button (`data-testid="admin-image-url-load"`) containing an `svg` icon.
- When a valid `.webp`, `.png`, `.jpg`, or `.jpeg` file (`<= 10 MB`) is selected via `data-testid="admin-image-file-input"`, the modal must display the image inside `data-testid="admin-image-preview-pane"` at `data-testid="admin-image-preview"` without calling `POST /api/admin/upload` yet.
- When a valid `http(s)` URL is entered in `data-testid="admin-image-url-input"` and `URL'den yükle` is clicked, the modal must `POST` JSON `{ url }` to `/api/admin/image-from-url` and display the returned image inside `data-testid="admin-image-preview-pane"` at `data-testid="admin-image-preview"` without calling `POST /api/admin/upload` yet.
- When `Görseli düzenle` opens for an existing image whose path is an external `http(s)://` URL, the modal must fetch it via `POST /api/admin/image-from-url` so the image can be cropped and saved to disk; when the existing path is a relative local asset path (such as `urun-slug/main.webp`), the modal must load it from its resolved local `/assets/...` URL.
- `data-testid="admin-image-config-pane"` must render a `1:1 kırp` checkbox/switch (`data-testid="admin-image-crop-toggle"`) that defaults to checked (`true`) whenever an image is loaded in the modal.
- While `data-testid="admin-image-crop-toggle"` is checked and an image is loaded, `data-testid="admin-image-preview-pane"` must render the `1:1` square crop viewport (`data-testid="admin-image-crop-stage"`, `data-crop-enabled="true"`) and enable a zoom range control (`data-testid="admin-image-zoom"`, `aria-label="Yakınlaştır"`) and a `Sıfırla` button (`data-testid="admin-image-crop-reset"`) in the configuration pane.
- When `data-testid="admin-image-crop-toggle"` is unchecked, the modal must switch `data-testid="admin-image-crop-stage"` to uncropped preview mode (`data-crop-enabled="false"`) and disable `data-testid="admin-image-zoom"`.
- `data-testid="admin-image-modal-footer"` must render a `Vazgeç` button and a `Görseli kaydet` button (`data-testid="admin-image-save"` containing an `svg` icon), with `Görseli kaydet` disabled whenever no image is currently loaded in the preview.
- When `Görseli kaydet` is clicked with `1:1 kırp` unchecked, the modal must upload the uncropped image `File`/`Blob` (preserving its `.webp`, `.png`, `.jpg`, or `.jpeg` format) and `productSlug` as `multipart/form-data` to `POST /api/admin/upload`.
- When `Görseli kaydet` is clicked with `1:1 kırp` checked, the modal must produce a `1:1` square cropped image `Blob` in the source format (`image/webp`, `image/png`, or `image/jpeg`) reflecting the active zoom and pan offset, and upload it with `productSlug` as `multipart/form-data` to `POST /api/admin/upload`.
- When `POST /api/admin/upload` succeeds in **add mode**, the modal must close and append the returned relative `path` to the end of the product form's `images` list without submitting the product form itself.
- When `POST /api/admin/upload` succeeds in **edit mode** for tile index `i`, the modal must close and replace `images[i]` in place (preserving the tile's position, including index `0` when editing the main image) with the returned relative `path` without submitting the product form itself.

## Edge cases and error handling

- When both `Ad` (`admin-product-name`) and `Kısa ad` (`admin-product-slug`) are empty or produce an empty slug (`toKebabSlug` returns `""`, such as on a fresh `/admin/urunler/yeni` page), `data-testid="admin-product-add-image"` must be disabled (`disabled`) and the `Görseller` section must display the helper text `"Görsel eklemek için önce ürün adı veya kısa ad girin."`; once a valid name or slug is typed, `Görsel ekle` must become enabled and the helper text must disappear.
- When a user selects a local file whose extension or MIME type is not `.webp`, `.png`, `.jpg`, or `.jpeg` (for example `anim.gif`, `icon.svg`, `photo.avif`, or `doc.pdf`), the modal must stay open, render an error inside `role="alert"` (`"Yalnızca .webp, .png, .jpg veya .jpeg dosyaları yüklenebilir."`), and not load that file into the preview.
- When a user selects a local file larger than `10 MB` (`10 * 1024 * 1024` bytes), the modal must stay open, render `"Dosya 10 MB sınırını aşıyor."` inside `role="alert"`, and not load that file into the preview.
- When `URL'den yükle` is clicked while `data-testid="admin-image-url-input"` is empty or is not a valid `http:` / `https:` URL, the modal must render a Turkish validation error inside `role="alert"` and must not call `fetch`.
- When `POST /api/admin/image-from-url` fails (such as unsupported remote format, file over `10 MB`, or network/server error), the modal must stay open and display the error message inside `role="alert"`.
- When `POST /api/admin/upload` fails on `Görseli kaydet`, the modal must stay open, display the API error message inside `role="alert"`, and leave the product form's `images` list unchanged.
- When `Vazgeç`, the `aria-label="Kapat"` button, or the `Escape` key is activated while the modal is open, the modal must close so no `role="dialog"` remains in the document, must not call `POST /api/admin/upload`, and must leave `images` unchanged.

## Out of scope

- Using the image modal for the `Varyant görseli` input column inside the `Varyasyonlar` table (this spec applies only to the product's main `Görseller` section).
- Freeform or non-`1:1` aspect ratio presets (such as `4:3` or `16:9`), rotation, or colour filters.
- Multi-file batch upload in a single modal session.
- Storefront product gallery or card components.

## Context / notes

- Relevant existing files: `src/components/admin/AdminProductForm.js`, `src/components/admin/AdminDialog.js`, `src/admin/api.js` (`adminFetch`), `src/utils/image-url.js` (`resolveAssetUrl`), `src/utils/slugify.js` (`toKebabSlug`), and `src/pages/admin/admin-product-editor.test.js`.
- Note on existing assertions in `src/pages/admin/admin-product-editor.test.js`:
  - The first test (`"renders a dedicated create page with all fields..."`) currently asserts on `admin-product-upload`, `admin-product-image-url`, and `URL ekle`. Update that test to assert on `admin-product-add-image` (`Görsel ekle` with an `svg` icon, disabled while name/slug are empty on `/admin/urunler/yeni`) and the absence of the removed inline controls.
  - Preserve the second test (`"shows a centered delete icon on a product image only while that image is hovered"`): keep `remove.parentElement` as the hover overlay element carrying `"absolute"`, `"inset-0"`, `"flex"`, `"items-center"`, `"justify-center"`, `"opacity-0"`, and `"group-hover:opacity-100"`, attach the tile-edit click handler to that overlay element, and call `event.stopPropagation()` in the `Sil` button's `onClick` so clicking `Sil` deletes without opening the modal.
- `AdminDialog` currently supports `size="md"` and `size="lg"` (`36rem`); either extend `AdminDialog` with an `"xl"` width (such as `w-[min(100%-2rem,56rem)]`) or build the wide `@radix-ui/react-dialog` shell directly so the left preview pane is large alongside the right configuration column and bottom footer.
- Keep `URL.createObjectURL` / `URL.revokeObjectURL` and HTML `<canvas>` cropping compatible with `jsdom` in Vitest: clean up object URLs on unmount/change, and extract or structure the `1:1` canvas crop helper so both real browsers (`HTMLCanvasElement.getContext("2d")` + `canvas.toBlob`) and unit tests in `src/**/*.test.js` can verify crop math (`sourceX`, `sourceY`, `sourceSize` from natural image dimensions, zoom, and pan) and `FormData` upload payloads deterministically.
