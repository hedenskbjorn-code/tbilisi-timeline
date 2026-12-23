// Pure Canvas icon geometry for map symbols (religious, science, education, monuments, etc.).
export function drawIconShape(g, shape) {
  if (shape === "ortho") {
    g.beginPath();
    g.moveTo(12, 3); g.lineTo(12, 21);
    g.moveTo(9, 6); g.lineTo(15, 6);
    g.moveTo(6.5, 10); g.lineTo(17.5, 10);
    g.moveTo(9, 15.5); g.lineTo(15, 17.5);
    g.stroke();
  } else if (shape === "cath") {
    g.beginPath(); g.moveTo(12, 3.5); g.lineTo(12, 20.5); g.moveTo(6.5, 9.5); g.lineTo(17.5, 9.5); g.stroke();
  } else if (shape === "arm") {
    g.beginPath();
    g.moveTo(12, 3.5); g.lineTo(12, 20.5); g.moveTo(5, 12); g.lineTo(19, 12);
    g.moveTo(10, 4.5); g.lineTo(14, 4.5); g.moveTo(10, 19.5); g.lineTo(14, 19.5);
    g.moveTo(6, 10); g.lineTo(6, 14); g.moveTo(18, 10); g.lineTo(18, 14);
    g.stroke();
  } else if (shape === "cross") {
    g.beginPath(); g.moveTo(12, 4.5); g.lineTo(12, 19.5); g.moveTo(6.5, 12); g.lineTo(17.5, 12); g.stroke();
  } else if (shape === "jew") {
    g.beginPath();
    g.moveTo(12, 3.5); g.lineTo(19, 16); g.lineTo(5, 16); g.closePath();
    g.moveTo(12, 20.5); g.lineTo(19, 8); g.lineTo(5, 8); g.closePath();
    g.stroke();
  } else if (shape === "mus") {
    g.beginPath();
    g.arc(11.5, 12, 7.2, 0.55, 5.73);
    g.arc(14.5, 12, 5.6, 5.45, 0.83, true);
    g.closePath();
    g.fill(); g.stroke();
    g.beginPath(); g.arc(17.8, 12, 1.5, 0, Math.PI * 2); g.fill();
  } else if (shape === "yaz") {
    g.beginPath(); g.arc(12, 12, 3.5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      g.moveTo(12 + Math.cos(a) * 5.2, 12 + Math.sin(a) * 5.2);
      g.lineTo(12 + Math.cos(a) * 8.8, 12 + Math.sin(a) * 8.8);
    }
    g.stroke();
  } else if (shape === "zor") {
    g.beginPath();
    g.moveTo(12, 4); g.quadraticCurveTo(17, 9.5, 14.5, 14.5); g.lineTo(9.5, 14.5); g.quadraticCurveTo(7, 9.5, 12, 4);
    g.moveTo(7.5, 18.5); g.lineTo(16.5, 18.5); g.moveTo(9, 16); g.lineTo(15, 16);
    g.fill(); g.stroke();
  } else if (shape === "micro") {
    g.beginPath();
    g.moveTo(14.5, 4); g.lineTo(10, 11.5); g.moveTo(13, 3); g.lineTo(16, 5);
    g.moveTo(9, 13); g.lineTo(13.5, 13);
    g.moveTo(13, 8.5); g.quadraticCurveTo(18.5, 11.5, 15, 18.5);
    g.moveTo(6.5, 19.5); g.lineTo(17.5, 19.5);
    g.stroke();
  } else if (shape === "book") {
    g.beginPath();
    g.moveTo(12, 6.5); g.quadraticCurveTo(8, 4.5, 4, 6.5); g.lineTo(4, 18.5); g.quadraticCurveTo(8, 16.5, 12, 18.5);
    g.quadraticCurveTo(16, 16.5, 20, 18.5); g.lineTo(20, 6.5); g.quadraticCurveTo(16, 4.5, 12, 6.5); g.lineTo(12, 18.5);
    g.stroke();
  } else if (shape === "blocks") {
    g.beginPath();
    g.rect(4.5, 12.5, 6.5, 6.5); g.rect(13, 12.5, 6.5, 6.5); g.rect(8.75, 5, 6.5, 6.5);
    g.stroke();
  } else if (shape === "mon") {
    g.beginPath();
    g.moveTo(12, 3.5); g.lineTo(14.5, 15.5); g.lineTo(9.5, 15.5); g.closePath();
    g.rect(7, 15.5, 10, 4);
    g.stroke();
  } else if (shape === "plq") {
    g.beginPath();
    g.rect(4.5, 6.5, 15, 11);
    g.moveTo(8, 10); g.lineTo(16, 10); g.moveTo(8, 13.5); g.lineTo(14, 13.5);
    g.stroke();
  } else if (shape === "mod") {
    g.beginPath();
    g.moveTo(4, 18.5); g.lineTo(12, 5); g.lineTo(20, 18.5);
    g.moveTo(7, 18.5); g.quadraticCurveTo(12, 11, 17, 18.5);
    g.stroke();
  } else if (shape === "lost") {
    g.beginPath();
    g.rect(5.5, 6.5, 13, 12);
    g.moveTo(4.5, 4.5); g.lineTo(19.5, 19.5); g.moveTo(19.5, 4.5); g.lineTo(4.5, 19.5);
    g.stroke();
  } else if (shape === "leaf") {
    g.beginPath();
    g.moveTo(12, 4); g.quadraticCurveTo(19, 8, 17, 15); g.quadraticCurveTo(12, 19, 7, 15); g.quadraticCurveTo(5, 8, 12, 4);
    g.moveTo(12, 11); g.lineTo(12, 20.5);
    g.stroke();
  } else if (shape === "bridge") {
    g.beginPath();
    g.moveTo(3.5, 12); g.lineTo(20.5, 12);
    g.moveTo(5, 17.5); g.quadraticCurveTo(12, 11, 19, 17.5);
    g.moveTo(5, 12); g.lineTo(5, 17.5); g.moveTo(19, 12); g.lineTo(19, 17.5);
    g.stroke();
  } else if (shape === "hill") {
    g.beginPath(); g.moveTo(3.5, 18); g.lineTo(10.5, 6); g.lineTo(14.5, 12.5); g.lineTo(17, 9); g.lineTo(20.5, 18); g.closePath(); g.stroke();
  } else if (shape === "market") {
    g.beginPath(); g.moveTo(4, 9.5); g.lineTo(6.5, 5); g.lineTo(17.5, 5); g.lineTo(20, 9.5); g.closePath();
    g.moveTo(6, 9.5); g.lineTo(6, 18.5); g.lineTo(18, 18.5); g.lineTo(18, 9.5); g.stroke();
  } else if (shape === "cem") {
    g.beginPath(); g.moveTo(7, 19); g.lineTo(7, 9); g.quadraticCurveTo(12, 4.5, 17, 9); g.lineTo(17, 19); g.closePath();
    g.moveTo(12, 9.5); g.lineTo(12, 15.5); g.moveTo(9.5, 12); g.lineTo(14.5, 12); g.stroke();
  } else if (shape === "arch") {
    g.beginPath();
    g.moveTo(5, 18.5); g.lineTo(19, 18.5);
    g.moveTo(7.5, 18.5); g.lineTo(7.5, 7); g.lineTo(11.5, 5);
    g.moveTo(16.5, 18.5); g.lineTo(16.5, 11); g.lineTo(13, 13);
    g.moveTo(6, 7); g.lineTo(11.5, 7);
    g.stroke();
  } else if (shape === "sq") {
    g.beginPath(); g.rect(5.5, 5.5, 13, 13); g.arc(12, 12, 2, 0, Math.PI * 2); g.stroke();
  } else if (shape === "mail") {
    g.beginPath();
    g.rect(4, 6.5, 16, 11);
    g.moveTo(4.5, 7); g.lineTo(12, 13); g.lineTo(19.5, 7);
    g.stroke();
  } else if (shape === "bldg") {
    g.beginPath(); g.rect(6, 4.5, 12, 15); g.moveTo(9.5, 8); g.lineTo(10.5, 8); g.moveTo(13.5, 8); g.lineTo(14.5, 8); g.moveTo(9.5, 12); g.lineTo(10.5, 12); g.moveTo(13.5, 12); g.lineTo(14.5, 12); g.stroke();
  } else {
    g.beginPath();
    g.moveTo(4, 9); g.lineTo(12, 4); g.lineTo(20, 9); g.closePath();
    g.moveTo(5, 19); g.lineTo(19, 19);
    g.moveTo(7, 9); g.lineTo(7, 19); g.moveTo(12, 9); g.lineTo(12, 19); g.moveTo(17, 9); g.lineTo(17, 19);
    g.stroke();
  }
}

export function makeMapIcon(shape, color) {
  const sz = 40, cv = document.createElement("canvas");
  cv.width = sz; cv.height = sz;
  const g = cv.getContext("2d");
  g.scale(sz / 24, sz / 24);
  g.lineCap = "round"; g.lineJoin = "round";
  g.strokeStyle = "#ffffff"; g.fillStyle = "#ffffff"; g.lineWidth = 4.6;
  drawIconShape(g, shape);
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 2.2;
  drawIconShape(g, shape);
  return g.getImageData(0, 0, sz, sz);
}
