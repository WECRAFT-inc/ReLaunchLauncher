// Carrousel de l'accueil : réglages du panel lus, images des encarts reprises sur les articles.
import assert from "node:assert/strict";
import { test } from "node:test";
import { carouselOf, cleanCar, extraLabel, newsImages } from "../src/renderer/ui/carousel";

test("carrousel : nombre, vitesse et défilement viennent du panel", () => {
  assert.deepEqual(carouselOf({ count: 2, autoplay: true, speedSeconds: 12 }, null), { n: 2, auto: true, seconds: 12 });
  assert.equal(carouselOf({ count: 2, autoplay: false, speedSeconds: 7 }, null).auto, false);
  assert.equal(carouselOf({ count: 2, autoplay: false, speedSeconds: 7 }, true).auto, true);
  assert.deepEqual(carouselOf(null, null), { n: 3, auto: true, seconds: 7 });
});

test("carrousel : anciens réglages figés du launcher oubliés, sauf un défilement coupé", () => {
  assert.equal(cleanCar({ on: true, n: 3, auto: true, speed: 6 }).auto, null);
  assert.equal(cleanCar({ on: true, n: 3, auto: false, speed: 6 }).auto, false);
  assert.equal(cleanCar({ auto: true }).auto, true);
  assert.equal(cleanCar(null).auto, null);
});

test("actualités : image de l'encart lié ; étiquette répétée retirée", () => {
  assert.deepEqual(newsImages([{ newsId: "a", img: "1" }, { newsId: "a", img: "2" }, { newsId: null, img: "3" }, { newsId: "b", img: null }]), { a: "1" });
  assert.equal(extraLabel("Event", "event "), "");
  assert.equal(extraLabel("Contenu", "Communauté"), "Communauté");
});
