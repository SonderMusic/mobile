module.exports = {
  DocumentDirectoryPath: '/mock/docs',
  CachesDirectoryPath: '/mock/cache',
  ExternalCachesDirectoryPath: '/mock/external-cache',
  readDir: jest.fn().mockResolvedValue([]),
  exists: jest.fn().mockResolvedValue(true),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  moveFile: jest.fn().mockResolvedValue(undefined),
  stat: jest.fn().mockResolvedValue({ size: 1024000 }),
  downloadFile: jest.fn().mockReturnValue({
    jobId: 1,
    promise: Promise.resolve({ statusCode: 200 }),
  }),
  stopDownload: jest.fn(),
  getFSInfo: jest.fn().mockResolvedValue({ freeSpace: 1000000000, totalSpace: 2000000000 }),
};
