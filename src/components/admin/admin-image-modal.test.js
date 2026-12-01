import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminProductEditorPage from "@/pages/admin/AdminProductEditorPage";
import { createSampleCatalog } from "@/data/sample-catalog";

const origCreateObjectURL = URL.createObjectURL;
const origRevokeObjectURL = URL.revokeObjectURL;
const origPointerEvent = globalThis.PointerEvent;
const origSetPointerCapture = HTMLElement.prototype.setPointerCapture;
const origReleasePointerCapture = HTMLElement.prototype.releasePointerCapture;
const origImgSrcDescriptor = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  "src"
);
const origNaturalWidthDescriptor = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  "naturalWidth"
);
const origNaturalHeightDescriptor = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  "naturalHeight"
);
const origCompleteDescriptor = Object.getOwnPropertyDescriptor(
  HTMLImageElement.prototype,
  "complete"
);
const origGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;

let mockImageSize = { width: 1200, height: 1800 };
let createObjectURLSpy;
let revokeObjectURLSpy;
let drawImageCalls;
let toBlobCalls;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function binaryImageResponse(
  bytes = "binary-image-content",
  mimeType = "image/webp",
  filename = "ornek-gorsel.webp"
) {
  return new Response(new Blob([bytes], { type: mimeType }), {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "X-Image-Filename": filename,
    },
  });
}

function mimeFromAssetPath(assetUrl) {
  if (/\.png(\?|$)/i.test(assetUrl)) return "image/png";
  if (/\.jpe?g(\?|$)/i.test(assetUrl)) return "image/jpeg";
  return "image/webp";
}

function mockAdminFetch(catalog, handler) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, options = {}) => {
      const url = String(input);
      const method = (options.method || "GET").toUpperCase();

      if (handler) {
        const custom = await handler(url, options, method);
        if (custom) return custom;
      }

      if (method === "GET" && url.includes("/api/admin/catalog")) {
        return jsonResponse(catalog);
      }

      if (method === "GET" && url.includes("/assets/")) {
        const filename = url.split("/").pop() || "yerel.webp";
        return binaryImageResponse(
          "local-asset-bytes",
          mimeFromAssetPath(url),
          filename
        );
      }

      if (method === "POST" && url.includes("/api/admin/image-from-url")) {
        return binaryImageResponse(
          "proxied-remote-bytes",
          "image/jpeg",
          "uzak-gorsel.jpg"
        );
      }

      if (method === "POST" && url.includes("/api/admin/upload")) {
        const slug =
          options.body instanceof FormData
            ? options.body.get("productSlug") || "urun"
            : "urun";
        return jsonResponse({ path: `${slug}/yuklenen-a1b2c3.webp` });
      }

      return jsonResponse(catalog);
    });
}

function renderEditor(route) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route
            path="/admin/urunler/yeni"
            element={<AdminProductEditorPage />}
          />
          <Route
            path="/admin/urunler/:id"
            element={<AdminProductEditorPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

function matchingCalls(fetchMock, method, urlPart) {
  return fetchMock.mock.calls.filter(
    ([url, opts]) =>
      String(url).includes(urlPart) &&
      (opts?.method || "GET").toUpperCase() === method
  );
}

function createSizedFile(name, mimeType, sizeBytes) {
  const file = new File([new Uint8Array(16)], name, { type: mimeType });
  Object.defineProperty(file, "size", {
    value: sizeBytes,
    configurable: true,
  });
  return file;
}

beforeEach(() => {
  mockImageSize = { width: 1200, height: 1800 };
  drawImageCalls = [];
  toBlobCalls = [];

  let objectUrlSeq = 0;
  createObjectURLSpy = vi.fn(() => {
    objectUrlSeq += 1;
    return `blob:http://localhost/mock-image-${objectUrlSeq}`;
  });
  revokeObjectURLSpy = vi.fn();
  URL.createObjectURL = createObjectURLSpy;
  URL.revokeObjectURL = revokeObjectURLSpy;

  if (!globalThis.PointerEvent) {
    class MockPointerEvent extends MouseEvent {
      constructor(type, params = {}) {
        super(type, params);
        this.pointerId = params.pointerId ?? 1;
        this.pointerType = params.pointerType ?? "mouse";
      }
    }
    globalThis.PointerEvent = MockPointerEvent;
  }
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => {};
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => {};
  }

  Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", {
    configurable: true,
    get() {
      return this._mockNaturalWidth ?? mockImageSize.width;
    },
  });
  Object.defineProperty(HTMLImageElement.prototype, "naturalHeight", {
    configurable: true,
    get() {
      return this._mockNaturalHeight ?? mockImageSize.height;
    },
  });
  Object.defineProperty(HTMLImageElement.prototype, "complete", {
    configurable: true,
    get() {
      return true;
    },
  });
  if (origImgSrcDescriptor?.set) {
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      configurable: true,
      get() {
        return origImgSrcDescriptor.get.call(this);
      },
      set(value) {
        origImgSrcDescriptor.set.call(this, value);
        if (value) {
          queueMicrotask(() => {
            this.dispatchEvent(new Event("load"));
          });
        }
      },
    });
  }

  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function mockStageRect() {
      if (this.dataset?.testid === "admin-image-crop-stage") {
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          width: 300,
          height: 300,
          right: 300,
          bottom: 300,
          toJSON: () => ({}),
        };
      }
      return origGetBoundingClientRect.call(this);
    }
  );

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function mock2dContext(contextType) {
      if (contextType !== "2d") return null;
      const canvasEl = this;
      return {
        canvas: canvasEl,
        imageSmoothingEnabled: true,
        imageSmoothingQuality: "high",
        clearRect: vi.fn(),
        fillRect: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        scale: vi.fn(),
        drawImage: vi.fn((...args) => {
          drawImageCalls.push({
            args,
            canvasWidth: canvasEl.width,
            canvasHeight: canvasEl.height,
          });
        }),
      };
    }
  );

  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    function mockToBlob(callback, mimeType = "image/png", quality) {
      toBlobCalls.push({
        mimeType,
        quality,
        canvasWidth: this.width,
        canvasHeight: this.height,
      });
      callback(new Blob(["cropped-image-bytes"], { type: mimeType }));
    }
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  URL.createObjectURL = origCreateObjectURL;
  URL.revokeObjectURL = origRevokeObjectURL;
  globalThis.PointerEvent = origPointerEvent;
  HTMLElement.prototype.setPointerCapture = origSetPointerCapture;
  HTMLElement.prototype.releasePointerCapture = origReleasePointerCapture;

  if (origImgSrcDescriptor) {
    Object.defineProperty(
      HTMLImageElement.prototype,
      "src",
      origImgSrcDescriptor
    );
  }
  if (origNaturalWidthDescriptor) {
    Object.defineProperty(
      HTMLImageElement.prototype,
      "naturalWidth",
      origNaturalWidthDescriptor
    );
  } else {
    delete HTMLImageElement.prototype.naturalWidth;
  }
  if (origNaturalHeightDescriptor) {
    Object.defineProperty(
      HTMLImageElement.prototype,
      "naturalHeight",
      origNaturalHeightDescriptor
    );
  } else {
    delete HTMLImageElement.prototype.naturalHeight;
  }
  if (origCompleteDescriptor) {
    Object.defineProperty(
      HTMLImageElement.prototype,
      "complete",
      origCompleteDescriptor
    );
  } else {
    delete HTMLImageElement.prototype.complete;
  }
});

describe("AdminImageModal and AdminProductForm image workflow", () => {
  it("disables Görsel ekle with helper text while derived slug is empty and enables it once name or slug is valid", async () => {
    mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/yeni");

    const form = await screen.findByTestId("admin-product-form");
    const imagesSection = within(form)
      .getByRole("heading", { name: "Görseller" })
      .closest("section");

    expect(
      within(form).queryByTestId("admin-product-upload")
    ).not.toBeInTheDocument();
    expect(
      within(form).queryByTestId("admin-product-image-url")
    ).not.toBeInTheDocument();
    expect(
      within(form).queryByRole("button", { name: "URL ekle" })
    ).not.toBeInTheDocument();

    const addButton = within(imagesSection).getByTestId(
      "admin-product-add-image"
    );
    expect(addButton).toHaveTextContent("Görsel ekle");
    expect(addButton.querySelector("svg")).not.toBeNull();
    expect(addButton).toBeDisabled();
    expect(
      within(imagesSection).getByText(
        "Görsel eklemek için önce ürün adı veya kısa ad girin."
      )
    ).toBeInTheDocument();

    fireEvent.change(within(form).getByTestId("admin-product-name"), {
      target: { value: "!!!" },
    });
    expect(addButton).toBeDisabled();
    expect(
      within(imagesSection).getByText(
        "Görsel eklemek için önce ürün adı veya kısa ad girin."
      )
    ).toBeInTheDocument();

    fireEvent.change(within(form).getByTestId("admin-product-name"), {
      target: { value: "Mat Siyah Lavabo" },
    });
    expect(addButton).not.toBeDisabled();
    expect(
      within(imagesSection).queryByText(
        "Görsel eklemek için önce ürün adı veya kısa ad girin."
      )
    ).not.toBeInTheDocument();

    fireEvent.change(within(form).getByTestId("admin-product-slug"), {
      target: { value: "---" },
    });
    expect(addButton).toBeDisabled();

    fireEvent.change(within(form).getByTestId("admin-product-slug"), {
      target: { value: "ozel-lavabo-kodu" },
    });
    expect(addButton).not.toBeDisabled();
  });

  it("opens Görsel ekle with preview, config, and footer regions, placeholder helper text, and disabled Görseli kaydet", async () => {
    mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await screen.findByTestId("admin-product-form");
    const imagesSection = within(form)
      .getByRole("heading", { name: "Görseller" })
      .closest("section");

    expect(
      within(form).queryByTestId("admin-product-upload")
    ).not.toBeInTheDocument();
    expect(
      within(form).queryByTestId("admin-product-image-url")
    ).not.toBeInTheDocument();

    const addButton = within(imagesSection).getByTestId(
      "admin-product-add-image"
    );
    expect(addButton).toHaveTextContent("Görsel ekle");
    expect(addButton.querySelector("svg")).not.toBeNull();
    expect(addButton).not.toBeDisabled();

    fireEvent.click(addButton);

    const modal = await screen.findByTestId("admin-image-modal");
    expect(modal).toHaveAttribute("role", "dialog");
    expect(
      within(modal).getByRole("heading", { name: "Görsel ekle" })
    ).toBeInTheDocument();

    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    expect(previewPane.contains(configPane)).toBe(false);
    expect(previewPane.contains(footer)).toBe(false);
    expect(configPane.contains(previewPane)).toBe(false);
    expect(configPane.contains(footer)).toBe(false);
    expect(footer.contains(previewPane)).toBe(false);
    expect(footer.contains(configPane)).toBe(false);

    expect(
      within(previewPane).queryByTestId("admin-image-preview")
    ).not.toBeInTheDocument();
    expect(previewPane.textContent.trim().length).toBeGreaterThan(0);

    const fileInput = within(configPane).getByTestId("admin-image-file-input");
    expect(fileInput).toHaveAttribute("type", "file");
    expect(fileInput).toHaveAttribute(
      "accept",
      ".webp,.png,.jpg,.jpeg,image/webp,image/png,image/jpeg"
    );

    expect(
      within(configPane).getByTestId("admin-image-url-input")
    ).toBeInTheDocument();
    const urlLoadButton = within(configPane).getByTestId(
      "admin-image-url-load"
    );
    expect(urlLoadButton).toHaveTextContent("URL'den yükle");
    expect(urlLoadButton.querySelector("svg")).not.toBeNull();

    expect(
      within(configPane).getByTestId("admin-image-crop-toggle")
    ).toBeInTheDocument();

    expect(
      within(footer).getByRole("button", { name: "Vazgeç" })
    ).toBeInTheDocument();
    const saveButton = within(footer).getByTestId("admin-image-save");
    expect(saveButton).toHaveTextContent("Görseli kaydet");
    expect(saveButton.querySelector("svg")).not.toBeNull();
    expect(saveButton).toBeDisabled();
  });

  it("previews local .webp/.png/.jpg/.jpeg files without calling upload yet, toggles 1:1 crop state, and revokes replaced object URLs", async () => {
    const fetchMock = mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await screen.findByTestId("admin-product-form");
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");
    const fileInput = within(configPane).getByTestId("admin-image-file-input");

    const webpFile = new File(["webp-bytes"], "lavabo.webp", {
      type: "image/webp",
    });
    fireEvent.change(fileInput, { target: { files: [webpFile] } });

    expect(
      await within(previewPane).findByTestId("admin-image-preview")
    ).toBeInTheDocument();
    expect(matchingCalls(fetchMock, "POST", "/api/admin/upload")).toHaveLength(
      0
    );

    const cropToggle = within(configPane).getByTestId(
      "admin-image-crop-toggle"
    );
    const cropStage = within(previewPane).getByTestId("admin-image-crop-stage");
    const zoomInput = within(configPane).getByTestId("admin-image-zoom");
    const resetButton = within(configPane).getByTestId(
      "admin-image-crop-reset"
    );
    const saveButton = within(footer).getByTestId("admin-image-save");

    expect(cropToggle).toBeChecked();
    expect(cropStage).toHaveAttribute("data-crop-enabled", "true");
    expect(zoomInput).toHaveAttribute("aria-label", "Yakınlaştır");
    expect(zoomInput).not.toBeDisabled();
    expect(resetButton).toHaveTextContent("Sıfırla");
    expect(resetButton).not.toBeDisabled();
    expect(saveButton).not.toBeDisabled();

    fireEvent.click(cropToggle);
    expect(cropToggle).not.toBeChecked();
    expect(cropStage).toHaveAttribute("data-crop-enabled", "false");
    expect(zoomInput).toBeDisabled();

    const exactTenMbJpeg = createSizedFile(
      "sinirda.jpeg",
      "image/jpeg",
      10 * 1024 * 1024
    );
    fireEvent.change(fileInput, { target: { files: [exactTenMbJpeg] } });

    await waitFor(() => {
      expect(cropToggle).toBeChecked();
    });
    expect(cropStage).toHaveAttribute("data-crop-enabled", "true");
    expect(zoomInput).not.toBeDisabled();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith(
      "blob:http://localhost/mock-image-1"
    );
    expect(matchingCalls(fetchMock, "POST", "/api/admin/upload")).toHaveLength(
      0
    );
  });

  it("loads a remote http(s) image via POST /api/admin/image-from-url into the preview without uploading yet", async () => {
    const fetchMock = mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await screen.findByTestId("admin-product-form");
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    fireEvent.change(within(configPane).getByTestId("admin-image-url-input"), {
      target: { value: "https://cdn.ornek.com/gorsel/armatur.png" },
    });
    fireEvent.click(within(configPane).getByTestId("admin-image-url-load"));

    expect(
      await within(previewPane).findByTestId("admin-image-preview")
    ).toBeInTheDocument();

    const proxyCalls = matchingCalls(
      fetchMock,
      "POST",
      "/api/admin/image-from-url"
    );
    expect(proxyCalls).toHaveLength(1);
    expect(JSON.parse(proxyCalls[0][1].body)).toEqual({
      url: "https://cdn.ornek.com/gorsel/armatur.png",
    });
    expect(matchingCalls(fetchMock, "POST", "/api/admin/upload")).toHaveLength(
      0
    );
    expect(
      within(configPane).getByTestId("admin-image-crop-toggle")
    ).toBeChecked();
    expect(within(footer).getByTestId("admin-image-save")).not.toBeDisabled();
  });

  it("uploads the uncropped File/Blob with productSlug when 1:1 kırp is unchecked and appends the saved path in add mode without submitting the product form", async () => {
    const fetchMock = mockAdminFetch(
      createSampleCatalog(),
      async (url, options, method) => {
        if (method === "POST" && url.includes("/api/admin/upload")) {
          return jsonResponse({
            path: "yeni-tezgah-lavabo/detay-u8v9w0.jpeg",
          });
        }
        return null;
      }
    );
    renderEditor("/admin/urunler/yeni");

    const form = await screen.findByTestId("admin-product-form");
    fireEvent.change(within(form).getByTestId("admin-product-name"), {
      target: { value: "Yeni Tezgah Lavabo" },
    });
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    const jpegFile = new File(["original-jpeg-payload"], "detay.jpeg", {
      type: "image/jpeg",
    });
    fireEvent.change(within(configPane).getByTestId("admin-image-file-input"), {
      target: { files: [jpegFile] },
    });
    await within(modal).findByTestId("admin-image-preview");

    fireEvent.click(within(configPane).getByTestId("admin-image-crop-toggle"));
    fireEvent.click(within(footer).getByTestId("admin-image-save"));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(toBlobCalls).toHaveLength(0);
    const uploads = matchingCalls(fetchMock, "POST", "/api/admin/upload");
    expect(uploads).toHaveLength(1);
    const formData = uploads[0][1].body;
    expect(formData).toBeInstanceOf(FormData);
    expect(formData.get("productSlug")).toBe("yeni-tezgah-lavabo");
    const uploadedFile = formData.get("file");
    expect(uploadedFile).toBeInstanceOf(Blob);
    expect(uploadedFile.type).toBe("image/jpeg");
    if (typeof uploadedFile.name === "string") {
      expect(uploadedFile.name.toLowerCase()).toMatch(/\.jpeg$/);
    }

    const tiles = within(form).getAllByTestId("admin-product-image");
    expect(tiles).toHaveLength(1);
    expect(tiles[0].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining("assets/yeni-tezgah-lavabo/detay-u8v9w0.jpeg")
    );
    expect(
      matchingCalls(fetchMock, "POST", "/api/admin/products")
    ).toHaveLength(0);
  });

  it("crops a rectangular image to 1:1 reflecting zoom and pan when 1:1 kırp is checked, resets with Sıfırla, and preserves source MIME format", async () => {
    mockImageSize = { width: 1200, height: 1800 };
    let uploadCount = 0;
    const fetchMock = mockAdminFetch(
      createSampleCatalog(),
      async (url, _options, method) => {
        if (method === "POST" && url.includes("/api/admin/upload")) {
          uploadCount += 1;
          return jsonResponse({
            path:
              uploadCount === 1
                ? "klasik-tasarim-urun-01/portre-c1d2e3.webp"
                : "klasik-tasarim-urun-01/dikey-f4g5h6.png",
          });
        }
        return null;
      }
    );
    renderEditor("/admin/urunler/101");

    const form = await screen.findByTestId("admin-product-form");
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(2);

    fireEvent.click(within(form).getByTestId("admin-product-add-image"));
    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    const webpFile = new File(["webp-portrait"], "portre.webp", {
      type: "image/webp",
    });
    fireEvent.change(within(configPane).getByTestId("admin-image-file-input"), {
      target: { files: [webpFile] },
    });
    const previewImg = await within(previewPane).findByTestId(
      "admin-image-preview"
    );
    fireEvent.load(previewImg);

    const cropStage = within(previewPane).getByTestId("admin-image-crop-stage");
    Object.defineProperty(cropStage, "clientWidth", {
      value: 300,
      configurable: true,
    });
    Object.defineProperty(cropStage, "clientHeight", {
      value: 300,
      configurable: true,
    });

    const zoomInput = within(configPane).getByTestId("admin-image-zoom");
    fireEvent.change(zoomInput, { target: { value: "2" } });

    fireEvent.pointerDown(cropStage, {
      clientX: 200,
      clientY: 200,
      button: 0,
      pointerId: 1,
    });
    fireEvent.mouseDown(cropStage, { clientX: 200, clientY: 200, button: 0 });
    fireEvent.pointerMove(cropStage, {
      clientX: 155,
      clientY: 140,
      pointerId: 1,
    });
    fireEvent.mouseMove(cropStage, { clientX: 155, clientY: 140 });
    fireEvent.pointerUp(cropStage, {
      clientX: 155,
      clientY: 140,
      pointerId: 1,
    });
    fireEvent.mouseUp(cropStage, { clientX: 155, clientY: 140 });

    fireEvent.click(within(footer).getByTestId("admin-image-save"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(drawImageCalls).toHaveLength(1);
    const [, sx1, sy1, sw1, sh1, dx1, dy1, dw1, dh1] = drawImageCalls[0].args;
    expect(sw1).toBeCloseTo(600, 0);
    expect(sh1).toBeCloseTo(600, 0);
    expect(sx1).toBeGreaterThan(300);
    expect(sx1).toBeLessThanOrEqual(600);
    expect(sy1).toBeGreaterThan(600);
    expect(sy1).toBeLessThanOrEqual(1200);
    expect(dx1).toBe(0);
    expect(dy1).toBe(0);
    expect(dw1).toBe(dh1);
    expect(dw1).toBeGreaterThan(0);

    expect(toBlobCalls).toHaveLength(1);
    expect(toBlobCalls[0].mimeType).toBe("image/webp");

    const uploads = matchingCalls(fetchMock, "POST", "/api/admin/upload");
    expect(uploads).toHaveLength(1);
    expect(uploads[0][1].body.get("productSlug")).toBe(
      "klasik-tasarim-urun-01"
    );
    expect(uploads[0][1].body.get("file").type).toBe("image/webp");
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(3);

    // Second upload: verify Sıfırla resets zoom and pan back to centered 1x square crop
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));
    const modal2 = await screen.findByTestId("admin-image-modal");
    const previewPane2 = within(modal2).getByTestId("admin-image-preview-pane");
    const configPane2 = within(modal2).getByTestId("admin-image-config-pane");
    const footer2 = within(modal2).getByTestId("admin-image-modal-footer");

    const pngFile = new File(["png-portrait"], "dikey.png", {
      type: "image/png",
    });
    fireEvent.change(
      within(configPane2).getByTestId("admin-image-file-input"),
      { target: { files: [pngFile] } }
    );
    const previewImg2 = await within(previewPane2).findByTestId(
      "admin-image-preview"
    );
    fireEvent.load(previewImg2);

    const cropStage2 = within(previewPane2).getByTestId(
      "admin-image-crop-stage"
    );
    const zoomInput2 = within(configPane2).getByTestId("admin-image-zoom");
    fireEvent.change(zoomInput2, { target: { value: "2" } });
    fireEvent.pointerDown(cropStage2, {
      clientX: 200,
      clientY: 200,
      button: 0,
      pointerId: 1,
    });
    fireEvent.pointerMove(cropStage2, {
      clientX: 120,
      clientY: 120,
      pointerId: 1,
    });
    fireEvent.pointerUp(cropStage2, {
      clientX: 120,
      clientY: 120,
      pointerId: 1,
    });

    fireEvent.click(within(configPane2).getByTestId("admin-image-crop-reset"));
    expect(Number(zoomInput2.value)).toBe(1);

    fireEvent.click(within(footer2).getByTestId("admin-image-save"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(drawImageCalls).toHaveLength(2);
    const [, sx2, sy2, sw2, sh2] = drawImageCalls[1].args;
    expect(sw2).toBeCloseTo(1200, 0);
    expect(sh2).toBeCloseTo(1200, 0);
    expect(sx2).toBeCloseTo(0, 0);
    expect(sy2).toBeCloseTo(300, 0);
    expect(toBlobCalls[1].mimeType).toBe("image/png");
  });

  it("opens Görseli düzenle on tile overlay click (local /assets/ vs external proxy), replaces images[i] in place, and deletes on Sil without opening modal", async () => {
    const catalog = createSampleCatalog();
    const product102 = catalog.products.find((item) => item.id === 102);
    product102.images = [
      "minimalist-seri-urun-02/main.webp",
      "https://picsum.photos/seed/dis-kaynak/800/800",
    ];

    let uploadCallIndex = 0;
    const fetchMock = mockAdminFetch(catalog, async (url, _options, method) => {
      if (method === "POST" && url.includes("/api/admin/upload")) {
        uploadCallIndex += 1;
        return jsonResponse({
          path:
            uploadCallIndex === 1
              ? "minimalist-seri-urun-02/main-yeni-111aaa.webp"
              : "minimalist-seri-urun-02/dis-yeni-222bbb.jpg",
        });
      }
      return null;
    });

    renderEditor("/admin/urunler/102");
    const form = await screen.findByTestId("admin-product-form");
    const initialTiles = within(form).getAllByTestId("admin-product-image");
    expect(initialTiles).toHaveLength(2);

    // Edit tile 0 (relative local path): loads from /assets/..., does NOT call image-from-url, replaces index 0 in place
    const tile0Overlay = within(initialTiles[0]).getByRole("button", {
      name: "Sil",
    }).parentElement;
    fireEvent.click(tile0Overlay);

    const editModal0 = await screen.findByTestId("admin-image-modal");
    expect(editModal0).toHaveAttribute("role", "dialog");
    expect(
      within(editModal0).getByRole("heading", { name: "Görseli düzenle" })
    ).toBeInTheDocument();

    const preview0 = await within(
      within(editModal0).getByTestId("admin-image-preview-pane")
    ).findByTestId("admin-image-preview");
    expect(
      matchingCalls(fetchMock, "POST", "/api/admin/image-from-url")
    ).toHaveLength(0);
    const fetchedLocalAsset =
      matchingCalls(
        fetchMock,
        "GET",
        "/assets/minimalist-seri-urun-02/main.webp"
      ).length > 0;
    const previewHasLocalAsset = (preview0.getAttribute("src") || "").includes(
      "/assets/minimalist-seri-urun-02/main.webp"
    );
    expect(fetchedLocalAsset || previewHasLocalAsset).toBe(true);

    const save0 = within(editModal0).getByTestId("admin-image-save");
    await waitFor(() => expect(save0).not.toBeDisabled());
    fireEvent.click(within(editModal0).getByTestId("admin-image-crop-toggle"));
    fireEvent.click(save0);

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    const tilesAfterEdit0 = within(form).getAllByTestId("admin-product-image");
    expect(tilesAfterEdit0).toHaveLength(2);
    expect(tilesAfterEdit0[0].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining(
        "assets/minimalist-seri-urun-02/main-yeni-111aaa.webp"
      )
    );
    expect(tilesAfterEdit0[1].querySelector("img")).toHaveAttribute(
      "src",
      "https://picsum.photos/seed/dis-kaynak/800/800"
    );
    expect(
      matchingCalls(fetchMock, "PUT", "/api/admin/products/")
    ).toHaveLength(0);

    // Edit tile 1 (external http(s) URL): proxies through POST /api/admin/image-from-url and replaces index 1 in place
    const tile1Overlay = within(tilesAfterEdit0[1]).getByRole("button", {
      name: "Sil",
    }).parentElement;
    fireEvent.click(tile1Overlay);

    const editModal1 = await screen.findByTestId("admin-image-modal");
    expect(
      within(editModal1).getByRole("heading", { name: "Görseli düzenle" })
    ).toBeInTheDocument();
    await within(
      within(editModal1).getByTestId("admin-image-preview-pane")
    ).findByTestId("admin-image-preview");

    const proxyCalls = matchingCalls(
      fetchMock,
      "POST",
      "/api/admin/image-from-url"
    );
    expect(proxyCalls).toHaveLength(1);
    expect(JSON.parse(proxyCalls[0][1].body)).toEqual({
      url: "https://picsum.photos/seed/dis-kaynak/800/800",
    });

    const save1 = within(editModal1).getByTestId("admin-image-save");
    await waitFor(() => expect(save1).not.toBeDisabled());
    fireEvent.click(within(editModal1).getByTestId("admin-image-crop-toggle"));
    fireEvent.click(save1);

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    const tilesAfterEdit1 = within(form).getAllByTestId("admin-product-image");
    expect(tilesAfterEdit1).toHaveLength(2);
    expect(tilesAfterEdit1[0].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining(
        "assets/minimalist-seri-urun-02/main-yeni-111aaa.webp"
      )
    );
    expect(tilesAfterEdit1[1].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining(
        "assets/minimalist-seri-urun-02/dis-yeni-222bbb.jpg"
      )
    );

    // Clicking Sil inside the hover overlay removes the image without opening any dialog
    fireEvent.click(
      within(tilesAfterEdit1[0]).getByRole("button", { name: "Sil" })
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const remainingTiles = within(form).getAllByTestId("admin-product-image");
    expect(remainingTiles).toHaveLength(1);
    expect(remainingTiles[0].querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining(
        "assets/minimalist-seri-urun-02/dis-yeni-222bbb.jpg"
      )
    );
  });

  it("shows role=alert errors for disallowed file formats, files over 10 MB, and empty or non-http(s) URLs without loading preview or calling fetch", async () => {
    const fetchMock = mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await screen.findByTestId("admin-product-form");
    fireEvent.click(within(form).getByTestId("admin-product-add-image"));

    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");
    const fileInput = within(configPane).getByTestId("admin-image-file-input");

    const disallowedFiles = [
      new File(["gif89a"], "anim.gif", { type: "image/gif" }),
      new File(["<svg></svg>"], "icon.svg", { type: "image/svg+xml" }),
      new File(["avif"], "photo.avif", { type: "image/avif" }),
      new File(["%PDF"], "doc.pdf", { type: "application/pdf" }),
    ];

    for (const invalidFile of disallowedFiles) {
      fireEvent.change(fileInput, { target: { files: [invalidFile] } });
      expect(within(modal).getByRole("alert")).toHaveTextContent(
        "Yalnızca .webp, .png, .jpg veya .jpeg dosyaları yüklenebilir."
      );
      expect(
        within(previewPane).queryByTestId("admin-image-preview")
      ).not.toBeInTheDocument();
      expect(within(footer).getByTestId("admin-image-save")).toBeDisabled();
    }

    const oversizedFile = createSizedFile(
      "cok-buyuk.webp",
      "image/webp",
      10 * 1024 * 1024 + 1
    );
    fireEvent.change(fileInput, { target: { files: [oversizedFile] } });
    expect(within(modal).getByRole("alert")).toHaveTextContent(
      "Dosya 10 MB sınırını aşıyor."
    );
    expect(
      within(previewPane).queryByTestId("admin-image-preview")
    ).not.toBeInTheDocument();
    expect(within(footer).getByTestId("admin-image-save")).toBeDisabled();

    const callsBeforeUrlChecks = fetchMock.mock.calls.length;
    const urlInput = within(configPane).getByTestId("admin-image-url-input");
    const urlLoadButton = within(configPane).getByTestId(
      "admin-image-url-load"
    );

    fireEvent.change(urlInput, { target: { value: "   " } });
    fireEvent.click(urlLoadButton);
    expect(
      within(modal).getByRole("alert").textContent.trim().length
    ).toBeGreaterThan(0);
    expect(fetchMock.mock.calls).toHaveLength(callsBeforeUrlChecks);

    for (const badUrl of [
      "gecersiz-url",
      "ftp://ornek.com/gorsel.webp",
      "data:image/png;base64,AAAA",
    ]) {
      fireEvent.change(urlInput, { target: { value: badUrl } });
      fireEvent.click(urlLoadButton);
      expect(
        within(modal).getByRole("alert").textContent.trim().length
      ).toBeGreaterThan(0);
      expect(fetchMock.mock.calls).toHaveLength(callsBeforeUrlChecks);
    }
  });

  it("keeps the modal open, renders API errors in role=alert, and leaves images unchanged when image-from-url or upload fails", async () => {
    mockAdminFetch(createSampleCatalog(), async (url, _options, method) => {
      if (method === "POST" && url.includes("/api/admin/image-from-url")) {
        return jsonResponse({ error: "Desteklenmeyen dosya türü." }, 400);
      }
      if (method === "POST" && url.includes("/api/admin/upload")) {
        return jsonResponse({ error: "Görsel diske yazılamadı." }, 500);
      }
      return null;
    });

    renderEditor("/admin/urunler/101");
    const form = await screen.findByTestId("admin-product-form");
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(2);

    fireEvent.click(within(form).getByTestId("admin-product-add-image"));
    const modal = await screen.findByTestId("admin-image-modal");
    const previewPane = within(modal).getByTestId("admin-image-preview-pane");
    const configPane = within(modal).getByTestId("admin-image-config-pane");
    const footer = within(modal).getByTestId("admin-image-modal-footer");

    fireEvent.change(within(configPane).getByTestId("admin-image-url-input"), {
      target: { value: "https://ornek.com/animasyon.gif" },
    });
    fireEvent.click(within(configPane).getByTestId("admin-image-url-load"));

    expect(await within(modal).findByRole("alert")).toHaveTextContent(
      "Desteklenmeyen dosya türü."
    );
    expect(screen.getByTestId("admin-image-modal")).toBeInTheDocument();
    expect(
      within(previewPane).queryByTestId("admin-image-preview")
    ).not.toBeInTheDocument();

    const validFile = new File(["valid-webp"], "saglam.webp", {
      type: "image/webp",
    });
    fireEvent.change(within(configPane).getByTestId("admin-image-file-input"), {
      target: { files: [validFile] },
    });
    await within(previewPane).findByTestId("admin-image-preview");
    fireEvent.click(within(configPane).getByTestId("admin-image-crop-toggle"));
    fireEvent.click(within(footer).getByTestId("admin-image-save"));

    expect(await within(modal).findByRole("alert")).toHaveTextContent(
      "Görsel diske yazılamadı."
    );
    expect(screen.getByTestId("admin-image-modal")).toBeInTheDocument();
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(2);
  });

  it("closes the modal on Vazgeç, Kapat button, and Escape key without uploading or changing product images", async () => {
    const fetchMock = mockAdminFetch(createSampleCatalog());
    renderEditor("/admin/urunler/101");

    const form = await screen.findByTestId("admin-product-form");
    const addButton = within(form).getByTestId("admin-product-add-image");

    // 1. Vazgeç button
    fireEvent.click(addButton);
    const modal1 = await screen.findByTestId("admin-image-modal");
    fireEvent.change(within(modal1).getByTestId("admin-image-file-input"), {
      target: {
        files: [new File(["bytes"], "bir.webp", { type: "image/webp" })],
      },
    });
    await within(modal1).findByTestId("admin-image-preview");
    fireEvent.click(
      within(within(modal1).getByTestId("admin-image-modal-footer")).getByRole(
        "button",
        { name: "Vazgeç" }
      )
    );
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // 2. aria-label="Kapat" button
    fireEvent.click(addButton);
    const modal2 = await screen.findByTestId("admin-image-modal");
    fireEvent.change(within(modal2).getByTestId("admin-image-file-input"), {
      target: {
        files: [new File(["bytes"], "iki.png", { type: "image/png" })],
      },
    });
    await within(modal2).findByTestId("admin-image-preview");
    fireEvent.click(within(modal2).getByRole("button", { name: "Kapat" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // 3. Escape key
    fireEvent.click(addButton);
    const modal3 = await screen.findByTestId("admin-image-modal");
    fireEvent.change(within(modal3).getByTestId("admin-image-file-input"), {
      target: {
        files: [new File(["bytes"], "uc.jpg", { type: "image/jpeg" })],
      },
    });
    await within(modal3).findByTestId("admin-image-preview");
    fireEvent.keyDown(modal3, { key: "Escape", code: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    expect(matchingCalls(fetchMock, "POST", "/api/admin/upload")).toHaveLength(
      0
    );
    expect(within(form).getAllByTestId("admin-product-image")).toHaveLength(2);
  });
});
