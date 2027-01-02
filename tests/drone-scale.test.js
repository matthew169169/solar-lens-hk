import test from 'node:test';
import assert from 'node:assert/strict';
import { readDroneMetadata, readGps, readLens, lensOf, droneGsd, applyDroneScale, takeoffFromArea, checkTakeoff, sameFrame } from '../src/drone-scale.js';
import { summary, pixelAreaM2 } from '../src/geometry.js';
import { validateProject } from '../src/project-data.js';

// A minimal JPEG header like a DJI FC3682 photo: EXIF (make, model, focal lengths, size) plus DJI XMP.
function djiJpeg({ relative = '+204.50', focal35 = 24, width = 4000, height = 2250, little = true, zoom = 0, xmp: withXmp = true } = {}) {
  const bytes = [], u16 = v => little ? [v & 255, v >> 8] : [v >> 8, v & 255];
  const u32 = v => little ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const ascii = t => [...Buffer.from(t + '\0', 'latin1')];
  // TIFF: header(8) · IFD0 at 8 with 3 entries · Exif IFD · data area
  const make = ascii('DJI'), model = ascii('FC3682');
  const ifd0 = 8, ifd0Size = 2 + 3 * 12 + 4, exif = ifd0 + ifd0Size, exifSize = 2 + (zoom ? 5 : 4) * 12 + 4, data = exif + exifSize;
  const modelAt = data, focalAt = modelAt + model.length;
  const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(ifd0),
    ...u16(3),
    ...u16(0x010f), ...u16(2), ...u32(make.length), ...make, ...Array(4 - make.length).fill(0),
    ...u16(0x0110), ...u16(2), ...u32(model.length), ...u32(modelAt),
    ...u16(0x8769), ...u16(4), ...u32(1), ...u32(exif),
    ...u32(0),
    ...u16(zoom ? 5 : 4),
    ...u16(0x920a), ...u16(5), ...u32(1), ...u32(focalAt),
    ...u16(0xa002), ...u16(4), ...u32(1), ...u32(width),
    ...u16(0xa003), ...u16(4), ...u32(1), ...u32(height),
    ...(zoom ? [...u16(0xa404), ...u16(5), ...u32(1), ...u32(focalAt + 8)] : []),
    ...u16(0xa405), ...u16(3), ...u32(1), ...u16(focal35), 0, 0,
    ...u32(0),
    ...model, ...u32(672), ...u32(100), ...(zoom ? [...u32(zoom * 100), ...u32(100)] : [])];
  const app1 = [...Buffer.from('Exif\0\0', 'latin1'), ...tiff];
  const xmp = [...Buffer.from(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:Description drone-dji:AbsoluteAltitude="+249.98" drone-dji:RelativeAltitude="${relative}" drone-dji:GimbalPitchDegree="+0.00"/></x:xmpmeta>`, 'latin1')];
  bytes.push(0xff, 0xd8, 0xff, 0xe1, ...[(app1.length + 2) >> 8, (app1.length + 2) & 255], ...app1);
  if (withXmp) bytes.push(0xff, 0xe1, ...[(xmp.length + 2) >> 8, (xmp.length + 2) & 255], ...xmp); bytes.push(0xff, 0xd9);
  return new Uint8Array(bytes).buffer;
}

test('reads camera and flight height from DJI EXIF and XMP in either byte order', () => {
  for (const little of [true, false]) {
    const d = readDroneMetadata(djiJpeg({ little }));
    assert.equal(d.make, 'DJI');
    assert.equal(d.model, 'FC3682');
    assert.equal(d.focal35, 24);
    assert.ok(Math.abs(d.focalMm - 6.72) < 1e-9);
    assert.deepEqual([d.imageWidth, d.imageHeight, d.relativeAltitude, d.gimbalPitch], [4000, 2250, 204.5, 0]);
  }
  assert.equal(readDroneMetadata(djiJpeg({ relative: 'x' })), null, 'no usable height, no drone scale');
  assert.equal(readDroneMetadata(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer), null, 'not a JPEG');
});

test('digital zoom narrows the view, so the scale halves at 2×', () => {
  const plain = readDroneMetadata(djiJpeg()), zoomed = readDroneMetadata(djiJpeg({ zoom: 2 }));
  assert.equal(plain.zoom, undefined); assert.equal(readDroneMetadata(djiJpeg({ zoom: 1 })).zoom, undefined); assert.equal(zoomed.zoom, 2);
  assert.ok(Math.abs(droneGsd(zoomed, 4000, 0) * 2 - droneGsd(plain, 4000, 0)) < 1e-12);
  assert.equal(takeoffFromArea(zoomed, 4000, 10000, 10000 * droneGsd(zoomed, 4000, 12) ** 2), 12);
  assert.equal(readLens(djiJpeg({ zoom: 2 })), 48); assert.equal(lensOf(plain), 24);
  // A phone or camera photo has a lens but no flight height. Phones already include zoom in this value.
  const phone = djiJpeg({ focal35: 52, zoom: 2, xmp: false }); assert.equal(readDroneMetadata(phone), null); assert.equal(readLens(phone), 52);
  assert.equal(readLens(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer), null);
});

test('metres per pixel follow height above the roofs, matching the measured Hong Lok Yuen courts', () => {
  const d = { relativeAltitude: 204.5, focal35: 24 };
  // FC3682: 34.61 mm ÷ (24 × 4,000 px) = 0.0003606 m per pixel per metre of height.
  assert.ok(Math.abs(droneGsd(d, 4000, 0) - .07374) < .00002);
  // With the take-off ≈ 78 m above the scene, a 23.77 m court side spans ≈ 233 px (measured 233–238).
  assert.ok(Math.abs(23.77 / droneGsd(d, 4000, 78) - 233.3) < 1);
  assert.equal(droneGsd(d, 4000, -200), null, 'under 5 m above the roofs gives no scale');
  assert.equal(droneGsd({ relativeAltitude: -1.9, focal35: 24 }, 4000, 0), null);
  // A resized photo scales with its width; a cropped one is refused.
  assert.ok(Math.abs(droneGsd(d, 2000, 78) - 2 * droneGsd(d, 4000, 78)) < 1e-12);
  assert.equal(sameFrame({ imageWidth: 4000, imageHeight: 2250 }, 2000, 1125), true);
  assert.equal(sameFrame({ imageWidth: 4000, imageHeight: 2250 }, 3000, 2250), false);
});

test('the approximate drone scale gives area and counts, and an outlined court calibrates the take-off height', () => {
  const drone = { make: 'DJI', model: 'FC3682', focal35: 24, imageWidth: 4000, imageHeight: 2250, relativeAltitude: 204.5 };
  const meta = applyDroneScale({ width: 4000, height: 2250, affine: null, crs: null, metric: false, drone }, 78);
  assert.equal(meta.georefSource, 'approximate drone scale');
  assert.equal(meta.drone.scaled, true);
  assert.equal(meta.drone.takeoff, 78);
  const gsd = Math.sqrt(pixelAreaM2(meta));
  // A 100 × 100 px outline at 0.1019 m per pixel ≈ 103.8 m², ≈ 47 panels of 2.2 m² at 0° tilt.
  const square = [[[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]];
  const s = summary({ meta, analyzed: true, features: [{ id: 'A1', rings: square }] }, { tilt: '0', moduleArea: '2.2' });
  assert.ok(Math.abs(s.plan - 1e4 * gsd * gsd) < 1e-9);
  assert.equal(s.count, Math.round(s.plan / 2.2));
  // Calibrating from a court outline of 233 × 103.3 px with its real 260.8 m² recovers the take-off height.
  const takeoff = takeoffFromArea(drone, 4000, 233 * 103.3, 23.77 * 10.97);
  assert.ok(takeoff > 75 && takeoff < 90, `court calibration gave ${takeoff} m`);
  assert.throws(() => takeoffFromArea(drone, 4000, 0, 260.8), /outlined area/);
  // Oblique photos and impossible heights carry drone details but no scale.
  for (const m of [applyDroneScale(meta, 78, { oblique: true }), applyDroneScale(meta, -300)]) {
    assert.equal(pixelAreaM2(m), null);
    assert.equal(m.drone.scaled, false);
  }
  assert.throws(() => checkTakeoff(''), /Take-off height/);
  assert.throws(() => checkTakeoff(600), /Take-off height/);
});

test('saved projects keep drone scale details and reject bad ones', () => {
  const drone = { make: 'DJI', model: 'FC3682', focal35: 24, imageWidth: 4000, imageHeight: 2250, relativeAltitude: 204.5 };
  const meta = applyDroneScale({ width: 4000, height: 2250, affine: null, crs: null, metric: false, drone }, -18);
  const project = d => ({ version: 1, images: [null, { name: 'DJI_0591.JPG', meta: { ...meta, drone: d }, preview: 'data:image/jpeg;base64,AAAA', features: [] }] });
  assert.doesNotThrow(() => validateProject(project(meta.drone)));
  for (const bad of [{ ...meta.drone, focal35: 0 }, { ...meta.drone, takeoff: 9000 }, { ...meta.drone, relativeAltitude: 'high' }, { ...meta.drone, scaled: 'yes' }])
    assert.throws(() => validateProject(project(bad)), /drone scale/);
});

test('GPS picks the location in both hemispheres and is not part of the stored drone details', () => {
  assert.equal(readGps(djiJpeg()), null, 'no GPS block');
  const buffer = djiJpeg();
  assert.ok(!('gps' in readDroneMetadata(buffer)) && !('lat' in readDroneMetadata(buffer)));
  assert.equal(readGps(new Uint8Array([1, 2, 3, 4]).buffer), null);
});
