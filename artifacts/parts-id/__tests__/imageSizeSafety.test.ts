import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

type MalformedImage = {
  name: string;
  bytes: number[];
};

function runParserInChild(
  bytes: number[],
  inputKind: "buffer" | "filename" = "filename",
): string {
  const script = `
    const fs = require("node:fs");
    const os = require("node:os");
    const path = require("node:path");
    const metroPackagePath = require.resolve("metro/package.json");
    const imageSizeEntry = require.resolve("image-size", {
      paths: [path.dirname(metroPackagePath)],
    });
    const imageSizePackage = require(imageSizeEntry);
    const sizeOf =
      typeof imageSizePackage === "function"
        ? imageSizePackage
        : imageSizePackage.imageSize;
    if (typeof sizeOf !== "function") {
      throw new TypeError("image-size does not expose a CommonJS parser");
    }
    const input = Uint8Array.from(${JSON.stringify(bytes)});
    const fixtureDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), "parts-id-image-size-"),
    );
    const fixturePath = path.join(fixtureDirectory, "crafted.png");
    fs.writeFileSync(fixturePath, input);
    const parserInput = ${inputKind === "filename" ? "fixturePath" : "input"};
    try {
      const result = sizeOf(parserInput);
      process.stdout.write(JSON.stringify({ result }));
    } catch (error) {
      process.stdout.write(JSON.stringify({ error: String(error && error.message) }));
    } finally {
      fs.rmSync(fixtureDirectory, { recursive: true, force: true });
    }
  `;
  return execFileSync(process.execPath, ["-e", script], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 1_000,
  });
}

const malformedImages: Array<MalformedImage> = [
  {
    name: "ICNS",
    // Header + a zero-length entry. The parser must reject it rather than
    // repeatedly adding zero to the entry offset.
    bytes: [0x69, 0x63, 0x6e, 0x73, 0, 0, 0, 16, 0x69, 0x63, 0x6e, 0x73, 0, 0, 0, 0],
  },
  {
    name: "JXL",
    // A valid JXL container signature followed by a zero-sized partial box.
    bytes: [
      0, 0, 0, 12, 0x4a, 0x58, 0x4c, 0x20,
      0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x6a, 0x78, 0x6c, 0x20, 0, 0, 0, 0,
      0, 0, 0, 0, 0x6a, 0x78, 0x6c, 0x70,
    ],
  },
  {
    name: "HEIF",
    // A valid HEIF brand followed by a zero-sized box while searching for
    // the metadata dimensions.
    bytes: [
      0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0,
      0, 0, 0, 0, 0x6d, 0x65, 0x74, 0x61,
    ],
  },
];

describe("Metro image-size safety patch", () => {
  it("loads a complete CommonJS package through Metro's dependency path", () => {
    const metroPackagePath = require.resolve("metro/package.json");
    const imageSizeEntry = require.resolve("image-size", {
      paths: [path.dirname(metroPackagePath)],
    });
    let packageRoot = path.dirname(imageSizeEntry);
    let packageJsonPath = path.join(packageRoot, "package.json");
    while (
      !existsSync(packageJsonPath) ||
      (JSON.parse(readFileSync(packageJsonPath, "utf8")) as { name?: string }).name !==
        "image-size"
    ) {
      const parent = path.dirname(packageRoot);
      if (parent === packageRoot) {
        throw new Error("Could not locate image-size package root");
      }
      packageRoot = parent;
      packageJsonPath = path.join(packageRoot, "package.json");
    }
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      main?: string;
      exports?: {
        "."?: {
          require?: {
            default?: string;
          };
        };
      };
    };
    const declaredEntries = [
      packageJson.main,
      packageJson.exports?.["."]?.require?.default,
    ].filter((entry): entry is string => typeof entry === "string");

    expect(declaredEntries.length).toBeGreaterThan(0);
    for (const entry of declaredEntries) {
      expect(existsSync(path.resolve(packageRoot, entry))).toBe(true);
    }
    expect(() => require(imageSizeEntry)).not.toThrow();
  });

  it("accepts the filename input Metro uses for image assets", () => {
    const metroPackagePath = require.resolve("metro/package.json");
    const imageSizeEntry = require.resolve("image-size", {
      paths: [path.dirname(metroPackagePath)],
    });
    const imageSizePackage = require(imageSizeEntry) as {
      default?: (input: string | Uint8Array) => { width: number; height: number };
      imageSize?: (input: string | Uint8Array) => { width: number; height: number };
    };
    const sizeOf = imageSizePackage.default ?? imageSizePackage.imageSize;
    const iconPath = path.resolve(process.cwd(), "assets/images/icon.png");

    expect(sizeOf).toEqual(expect.any(Function));
    expect(sizeOf?.(iconPath)).toMatchObject({
      width: expect.any(Number),
      height: expect.any(Number),
    });
  });

  it.each(malformedImages)(
    "terminates deterministically for malformed $name input through Metro's filename path",
    ({ bytes }) => {
      const output = JSON.parse(runParserInChild(bytes)) as {
        result?: unknown;
        error?: string;
      };
      expect(output.result).toBeUndefined();
      expect(output.error).toEqual(expect.any(String));
    },
  );

  it("also rejects malformed headers when Metro passes an in-memory buffer", () => {
    const firstMalformedImage = malformedImages[0];
    if (!firstMalformedImage) {
      throw new Error("Expected at least one malformed image fixture");
    }
    const { bytes } = firstMalformedImage;
    const output = JSON.parse(runParserInChild(bytes, "buffer")) as {
      result?: unknown;
      error?: string;
    };

    expect(output.result).toBeUndefined();
    expect(output.error).toEqual(expect.any(String));
  });
});
