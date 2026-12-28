if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error(`Ô Gì Đây? cần Node.js 24 trở lên. Đang chạy ${process.version}. Nếu dùng nvm, chạy nvm use.`);
  process.exitCode = 1;
}
