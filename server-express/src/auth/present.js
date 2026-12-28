/**
 * The account as the app sees it. `avatar` and `cover` are signed links, or null. `pinIsDefault` is
 * true while the account still has the PIN 000000, so the app can ask for a new one.
 */
async function publicUser(user, photos) {
  return {
    id: user._id.toString(),
    name: user.name ?? null,
    email: user.email ?? null,
    createdAt: user.createdAt ?? null,
    avatar: await photos.signedUrl(user.avatar),
    cover: await photos.signedUrl(user.cover),
    pinIsDefault: !user.pinHash,
  };
}

module.exports = { publicUser };
