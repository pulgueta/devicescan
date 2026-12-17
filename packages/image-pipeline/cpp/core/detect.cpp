#include "detect.hpp"

#include <algorithm>
#include <array>
#include <climits>
#include <cmath>
#include <sstream>
#include <stdexcept>

#include "resize.hpp"

// The outline detector. The steps:
// 1. Blur the small gray image, then calculate the gradient of each pixel (Sobel).
// 2. Find the edge pixels: the pixels where the gradient is a local maximum across the edge and is
//    stronger than the noise of the image.
// 3. Find straight lines with a Hough transform. Each edge pixel votes only for the lines that are
//    near the direction of its edge.
// 4. Make a quadrilateral from each set of 4 lines (2 pairs of almost parallel lines), and refuse the
//    shapes that a page cannot have.
// 5. Give each quadrilateral a score: the part of each side that has a clear edge with the correct
//    direction, with one polarity for the four sides (the page is lighter than all of the area
//    around it, or darker). The confidence is the score of the weakest side.
// 6. Take the best quadrilateral. Fit each side again to the edge pixels with sub-pixel positions,
//    then give the corners. A quadrilateral with a low confidence gives "not found".
namespace pipeline {

namespace {

constexpr double kPi = 3.14159265358979323846;

// An image with a shorter edge than this gives "not found": a page needs some pixels on each side.
constexpr int kMinEdge = 32;
// The Hough transform has one bin for each degree, and each edge pixel votes for the directions
// up to this number of degrees from its gradient direction.
constexpr int kAngles = 180;
constexpr int kVoteSpread = 4;
// The number of strongest lines that make the quadrilaterals.
constexpr int kMaxLines = 40;
// The area of a page in the image, as a part of the image area.
constexpr double kMinArea = 0.08;
// The angles of a page corner, in degrees.
constexpr double kMinCornerAngle = 40;
constexpr double kMaxCornerAngle = 140;
// Two opposite sides of a page have directions that differ by this number of degrees or less.
constexpr double kMaxOppositeAngle = 40;
// A corner can be outside the image by this part of the long edge. It then moves to the image edge.
constexpr double kCornerMargin = 0.015;
// The score of a side ignores this part of the side at each end, where a corner can be round or
// folded.
constexpr double kSideEnd = 0.06;
// The largest angle between the gradient of an edge pixel and the normal of a side that supports
// it, as a cosine (20 degrees).
constexpr double kAlignment = 0.94;

struct Gradients {
  int width = 0;
  int height = 0;
  std::vector<float> gx, gy, magnitude;
  // The minimum gradient magnitude of an edge pixel.
  float threshold = 0;

  size_t at(int x, int y) const { return static_cast<size_t>(y) * width + x; }
};

// A line n.p = d with the unit normal n = (cos theta, sin theta), in pixel positions.
struct Line {
  double nx, ny, d;
  int votes;
};

// For each step of 1 pixel along a line: the count of the steps before it that have an edge pixel
// with a positive (gradient along the normal) and a negative polarity.
struct Profile {
  double start = 0;  // The position along the line of the first step.
  std::vector<int> positive{0}, negative{0};
};

struct Candidate {
  std::array<Point, 4> corners;
  std::array<int, 4> lines;  // The line of each side: side k goes from corner k to corner k + 1.
  double confidence = 0;
  double rank = 0;
};

std::invalid_argument grayError(const GrayImage& image, const std::string& text) {
  std::ostringstream message;
  message << "The gray image " << image.width << " x " << image.height << text;
  return std::invalid_argument(message.str());
}

// A blur with the binomial kernel 1 6 15 20 15 6 1 in each direction (sigma about 1.2), then the
// Sobel gradient. The pixels on the border of the image get no gradient.
Gradients gradientsOf(const GrayImage& image) {
  int w = image.width, h = image.height;
  constexpr int kernel[] = {1, 6, 15, 20, 15, 6, 1};
  std::vector<int> across(static_cast<size_t>(w) * h);
  for (int y = 0; y < h; y++) {
    const uint8_t* row = image.pixels.data() + static_cast<size_t>(y) * w;
    for (int x = 0; x < w; x++) {
      int sum = 0;
      for (int k = 0; k < 7; k++) sum += kernel[k] * row[std::clamp(x + k - 3, 0, w - 1)];
      across[static_cast<size_t>(y) * w + x] = sum;
    }
  }
  std::vector<float> blurred(across.size());
  for (int y = 0; y < h; y++) {
    for (int x = 0; x < w; x++) {
      int sum = 0;
      for (int k = 0; k < 7; k++) sum += kernel[k] * across[static_cast<size_t>(std::clamp(y + k - 3, 0, h - 1)) * w + x];
      blurred[static_cast<size_t>(y) * w + x] = sum / 4096.0f;
    }
  }

  Gradients g;
  g.width = w;
  g.height = h;
  g.gx.assign(blurred.size(), 0);
  g.gy.assign(blurred.size(), 0);
  g.magnitude.assign(blurred.size(), 0);
  std::vector<float> interior;
  interior.reserve(static_cast<size_t>(w - 2) * (h - 2));
  for (int y = 1; y < h - 1; y++) {
    for (int x = 1; x < w - 1; x++) {
      auto b = [&](int dx, int dy) { return blurred[g.at(x + dx, y + dy)]; };
      float gx = (b(1, -1) + 2 * b(1, 0) + b(1, 1)) - (b(-1, -1) + 2 * b(-1, 0) + b(-1, 1));
      float gy = (b(-1, 1) + 2 * b(0, 1) + b(1, 1)) - (b(-1, -1) + 2 * b(0, -1) + b(1, -1));
      size_t i = g.at(x, y);
      g.gx[i] = gx;
      g.gy[i] = gy;
      g.magnitude[i] = std::sqrt(gx * gx + gy * gy);
      interior.push_back(g.magnitude[i]);
    }
  }
  // Most pixels are not on an edge, thus the median gradient is a measure of the noise and the
  // texture. An edge must be clearly stronger.
  auto middle = interior.begin() + static_cast<std::ptrdiff_t>(interior.size() / 2);
  std::nth_element(interior.begin(), middle, interior.end());
  g.threshold = std::max(10.0f, 3.0f * *middle);
  return g;
}

// True when the pixel is an edge pixel: its gradient is over the threshold and is a maximum along
// the gradient direction.
bool isEdge(const Gradients& g, int x, int y) {
  if (x < 1 || y < 1 || x >= g.width - 1 || y >= g.height - 1) return false;
  float m = g.magnitude[g.at(x, y)];
  if (m < g.threshold) return false;
  float ax = std::abs(g.gx[g.at(x, y)]), ay = std::abs(g.gy[g.at(x, y)]);
  int dx, dy;
  // The neighbour direction nearest to the gradient direction (tan 22.5 degrees = 0.414).
  if (ay <= 0.414f * ax) {
    dx = 1, dy = 0;
  } else if (ax <= 0.414f * ay) {
    dx = 0, dy = 1;
  } else {
    dx = 1, dy = (g.gx[g.at(x, y)] > 0) == (g.gy[g.at(x, y)] > 0) ? 1 : -1;
  }
  return m >= g.magnitude[g.at(x + dx, y + dy)] && m > g.magnitude[g.at(x - dx, y - dy)];
}

// The strongest lines of the Hough transform, at most kMaxLines.
std::vector<Line> findLines(const Gradients& g) {
  int w = g.width, h = g.height;
  double cx = w / 2.0, cy = h / 2.0;
  int radius = static_cast<int>(std::ceil(std::hypot(w, h) / 2)) + 1;
  int rhos = 2 * radius + 1;
  std::array<double, kAngles> cosines, sines;
  for (int t = 0; t < kAngles; t++) {
    cosines[t] = std::cos(t * kPi / kAngles);
    sines[t] = std::sin(t * kPi / kAngles);
  }
  std::vector<int> votes(static_cast<size_t>(kAngles) * rhos, 0);
  for (int y = 1; y < h - 1; y++) {
    for (int x = 1; x < w - 1; x++) {
      if (!isEdge(g, x, y)) continue;
      size_t i = g.at(x, y);
      double angle = std::atan2(g.gy[i], g.gx[i]) * kAngles / kPi;
      int center = static_cast<int>(std::lround(angle));
      double px = x + 0.5 - cx, py = y + 0.5 - cy;
      for (int k = -kVoteSpread; k <= kVoteSpread; k++) {
        int t = ((center + k) % kAngles + kAngles) % kAngles;
        int r = static_cast<int>(std::lround(px * cosines[t] + py * sines[t])) + radius;
        votes[static_cast<size_t>(t) * rhos + r]++;
      }
    }
  }

  // A line must be about as long as a tenth of the short edge.
  int minVotes = std::max(12, std::min(w, h) / 10);
  auto votesAt = [&](int t, int r) {
    // Direction t + 180 is direction t with the opposite sign of rho.
    if (t < 0 || t >= kAngles) {
      t = (t + kAngles) % kAngles;
      r = rhos - 1 - r;
    }
    return r < 0 || r >= rhos ? 0 : votes[static_cast<size_t>(t) * rhos + r];
  };
  std::vector<Line> lines;
  for (int t = 0; t < kAngles; t++) {
    for (int r = 0; r < rhos; r++) {
      int v = votes[static_cast<size_t>(t) * rhos + r];
      if (v < minVotes) continue;
      // A local maximum in 7 degrees and 9 pixels. Of two equal neighbours, the first one wins.
      bool peak = true;
      for (int dt = -3; dt <= 3 && peak; dt++) {
        for (int dr = -4; dr <= 4 && peak; dr++) {
          if (dt == 0 && dr == 0) continue;
          int other = votesAt(t + dt, r + dr);
          if (other > v || (other == v && (dt < 0 || (dt == 0 && dr < 0)))) peak = false;
        }
      }
      if (!peak) continue;
      double nx = cosines[t], ny = sines[t];
      lines.push_back({nx, ny, (r - radius) + nx * cx + ny * cy, v});
    }
  }
  std::stable_sort(lines.begin(), lines.end(), [](const Line& a, const Line& b) { return a.votes > b.votes; });
  if (lines.size() > kMaxLines) lines.resize(kMaxLines);
  return lines;
}

// The edge support along a line, from edge to edge of the image.
Profile profileOf(const Gradients& g, const Line& line) {
  // Positions along the line: p(s) = d n + s u, with u = (-ny, nx).
  double ux = -line.ny, uy = line.nx;
  double fx = line.d * line.nx, fy = line.d * line.ny;
  // The part of the line in the image (Liang-Barsky clipping).
  double low = -1e9, high = 1e9;
  auto clip = [&](double origin, double step, double limit) {
    if (std::abs(step) < 1e-12) {
      if (origin < 0 || origin > limit) high = low - 1;
      return;
    }
    double a = (0 - origin) / step, b = (limit - origin) / step;
    low = std::max(low, std::min(a, b));
    high = std::min(high, std::max(a, b));
  };
  clip(fx, ux, g.width);
  clip(fy, uy, g.height);
  Profile profile;
  profile.start = low;
  if (high < low) return profile;
  int steps = static_cast<int>(high - low) + 1;
  profile.positive.reserve(static_cast<size_t>(steps) + 1);
  profile.negative.reserve(static_cast<size_t>(steps) + 1);
  for (int k = 0; k < steps; k++) {
    double s = low + k + 0.5;
    bool positive = false, negative = false;
    // A side can be up to 2.5 pixels from the line: the Hough bins are 1 degree and 1 pixel, thus
    // on a long side a line that is 0.5 degrees wrong is 2 pixels from the edge at its ends.
    for (double offset : {-2.5, -1.75, -1.0, -0.5, 0.0, 0.5, 1.0, 1.75, 2.5}) {
      int x = static_cast<int>(std::floor(fx + s * ux + offset * line.nx));
      int y = static_cast<int>(std::floor(fy + s * uy + offset * line.ny));
      if (x < 0 || y < 0 || x >= g.width || y >= g.height) continue;
      size_t i = g.at(x, y);
      float m = g.magnitude[i];
      if (m < g.threshold) continue;
      double along = (g.gx[i] * line.nx + g.gy[i] * line.ny) / m;
      if (along >= kAlignment) positive = true;
      if (along <= -kAlignment) negative = true;
    }
    profile.positive.push_back(profile.positive.back() + (positive ? 1 : 0));
    profile.negative.push_back(profile.negative.back() + (negative ? 1 : 0));
  }
  return profile;
}

// The part of a side that has edge pixels, from 0 to 1, for each polarity.
struct Support {
  double lighterInside = 0;  // The page is lighter than the area outside it.
  double darkerInside = 0;   // The page is darker than the area outside it.
};

// The support of the side from `a` to `b` on `line`. `inside` is a point in the quadrilateral.
Support sideSupport(const Line& line, const Profile& profile, Point a, Point b, Point inside) {
  double ux = -line.ny, uy = line.nx;
  double sa = a.x * ux + a.y * uy, sb = b.x * ux + b.y * uy;
  if (sa > sb) std::swap(sa, sb);
  double length = sb - sa;
  if (length < 1) return {};
  double first = sa + kSideEnd * length, last = sb - kSideEnd * length;
  int steps = static_cast<int>(profile.positive.size()) - 1;
  auto index = [&](double s) { return std::clamp(static_cast<int>(std::lround(s - profile.start)), 0, steps); };
  int i = index(first), j = index(last);
  double count = std::max(1.0, last - first);
  double positive = std::min(1.0, (profile.positive[j] - profile.positive[i]) / count);
  double negative = std::min(1.0, (profile.negative[j] - profile.negative[i]) / count);
  // A positive edge pixel has a gradient along the normal: the level increases along the normal.
  bool insideAlongNormal = line.nx * inside.x + line.ny * inside.y > line.d;
  return insideAlongNormal ? Support{positive, negative} : Support{negative, positive};
}

bool intersect(const Line& a, const Line& b, Point& p) {
  double det = a.nx * b.ny - a.ny * b.nx;
  // Lines that differ by less than about 3 degrees do not make a corner.
  if (std::abs(det) < 0.05) return false;
  p = {(a.d * b.ny - b.d * a.ny) / det, (a.nx * b.d - b.nx * a.d) / det};
  return true;
}

double cross(Point o, Point a, Point b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }

// The angle between two line directions, from 0 to 90 degrees.
double angleBetween(const Line& a, const Line& b) {
  double c = std::min(1.0, std::abs(a.nx * b.nx + a.ny * b.ny));
  return std::acos(c) * 180 / kPi;
}

// Puts the corners in the order of Quad: clockwise on the screen, and the first corner has the
// smallest x + y. The lines move with their sides. Gives false for a shape that is not convex.
bool orderCorners(std::array<Point, 4>& corners, std::array<int, 4>& lines) {
  double area = 0;
  for (int k = 0; k < 4; k++) {
    const Point &p = corners[k], &q = corners[(k + 1) % 4];
    area += p.x * q.y - q.x * p.y;
  }
  if (area < 0) {
    // The reverse order: corners 0 3 2 1, and side k goes from the new corner k to the new corner
    // k + 1, thus the sides are 3 2 1 0.
    std::swap(corners[1], corners[3]);
    lines = {lines[3], lines[2], lines[1], lines[0]};
  }
  for (int k = 0; k < 4; k++) {
    if (cross(corners[k], corners[(k + 1) % 4], corners[(k + 2) % 4]) <= 0) return false;
  }
  int first = 0;
  for (int k = 1; k < 4; k++) {
    if (corners[k].x + corners[k].y < corners[first].x + corners[first].y) first = k;
  }
  std::rotate(corners.begin(), corners.begin() + first, corners.end());
  std::rotate(lines.begin(), lines.begin() + first, lines.end());
  return true;
}

// The quadrilateral of lines a and b (one pair of opposite sides) and lines c and d (the other
// pair), or false when the shape cannot be a page.
bool makeCandidate(const std::vector<Line>& lines, int a, int b, int c, int d, int width, int height,
                   Candidate& candidate) {
  std::array<Point, 4> corners;
  if (!intersect(lines[a], lines[c], corners[0]) || !intersect(lines[c], lines[b], corners[1]) ||
      !intersect(lines[b], lines[d], corners[2]) || !intersect(lines[d], lines[a], corners[3])) {
    return false;
  }
  double margin = kCornerMargin * std::max(width, height);
  for (Point& p : corners) {
    if (p.x < -margin || p.y < -margin || p.x > width + margin || p.y > height + margin) return false;
  }
  // Side k goes from corner k to corner k + 1.
  std::array<int, 4> sides{c, b, d, a};
  if (!orderCorners(corners, sides)) return false;
  double area = 0;
  for (int k = 0; k < 4; k++) {
    const Point &p = corners[k], &q = corners[(k + 1) % 4];
    area += (p.x * q.y - q.x * p.y) / 2;
    const Point& o = corners[(k + 3) % 4];
    double ax = o.x - p.x, ay = o.y - p.y, bx = q.x - p.x, by = q.y - p.y;
    double angle = std::acos(std::clamp((ax * bx + ay * by) / (std::hypot(ax, ay) * std::hypot(bx, by)), -1.0, 1.0)) *
                   180 / kPi;
    if (angle < kMinCornerAngle || angle > kMaxCornerAngle) return false;
  }
  if (area < kMinArea * width * height) return false;
  candidate.corners = corners;
  candidate.lines = sides;
  return true;
}

// A bilinear sample of the gradient along the normal (nx, ny) at a pixel position.
double normalGradient(const Gradients& g, double px, double py, double nx, double ny) {
  double u = px - 0.5, v = py - 0.5;
  int x0 = static_cast<int>(std::floor(u)), y0 = static_cast<int>(std::floor(v));
  if (x0 < 0 || y0 < 0 || x0 + 1 >= g.width || y0 + 1 >= g.height) return 0;
  double fx = u - x0, fy = v - y0;
  auto at = [&](int x, int y) {
    size_t i = g.at(x, y);
    return g.gx[i] * nx + g.gy[i] * ny;
  };
  return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
}

// Fits the side from `a` to `b` again to the strongest edge near it, with sub-pixel positions.
// Gives false when too few edge points are near the side.
bool refineSide(const Gradients& g, const Line& line, Point a, Point b, Line& refined) {
  double length = std::hypot(b.x - a.x, b.y - a.y);
  if (length < 8) return false;
  // The polarity of the side: the sign of the sum of the gradient along the normal.
  double sum = 0;
  int samples = static_cast<int>(length);
  for (int k = 0; k < samples; k++) {
    double t = (k + 0.5) / samples;
    sum += normalGradient(g, a.x + t * (b.x - a.x), a.y + t * (b.y - a.y), line.nx, line.ny);
  }
  double sign = sum >= 0 ? 1 : -1;
  std::vector<Point> points;
  for (int k = 0; k < samples; k++) {
    double t = (k + 0.5) / samples;
    if (t < 0.1 || t > 0.9) continue;
    double px = a.x + t * (b.x - a.x), py = a.y + t * (b.y - a.y);
    // The gradient along the normal at offsets of -3 to 3 pixels.
    std::array<double, 7> values;
    for (int o = 0; o < 7; o++) values[o] = sign * normalGradient(g, px + (o - 3) * line.nx, py + (o - 3) * line.ny, line.nx, line.ny);
    int best = static_cast<int>(std::max_element(values.begin() + 1, values.end() - 1) - values.begin());
    if (values[best] < g.threshold) continue;
    // A parabola through the maximum and its two neighbours gives the sub-pixel offset.
    double left = values[best - 1], right = values[best + 1];
    double curve = left - 2 * values[best] + right;
    double offset = (best - 3) + (curve < 0 ? std::clamp(0.5 * (left - right) / curve, -0.5, 0.5) : 0.0);
    points.push_back({px + offset * line.nx, py + offset * line.ny});
  }
  if (points.size() < std::max<size_t>(6, static_cast<size_t>(0.3 * samples))) return false;
  // The total least squares line: through the mean point, along the main direction of the points.
  double mx = 0, my = 0;
  for (Point p : points) mx += p.x, my += p.y;
  mx /= points.size();
  my /= points.size();
  double sxx = 0, syy = 0, sxy = 0;
  for (Point p : points) {
    sxx += (p.x - mx) * (p.x - mx);
    syy += (p.y - my) * (p.y - my);
    sxy += (p.x - mx) * (p.y - my);
  }
  double direction = 0.5 * std::atan2(2 * sxy, sxx - syy);
  double nx = -std::sin(direction), ny = std::cos(direction);
  // The refined line must be near the first line.
  if (std::abs(nx * line.nx + ny * line.ny) < std::cos(5 * kPi / 180)) return false;
  refined = {nx, ny, nx * mx + ny * my, line.votes};
  return true;
}

Quad toQuad(const std::array<Point, 4>& c) { return {c[0], c[1], c[2], c[3]}; }

void checkGray(const GrayImage& image) {
  if (image.width < 1 || image.height < 1) {
    throw grayError(image, " is not valid. The width and the height must be 1 pixel or more.");
  }
  if (std::max(image.width, image.height) > kDetectEdge) {
    std::ostringstream text;
    text << " is too large for the detector. The maximum edge is " << kDetectEdge << " pixels.";
    throw grayError(image, text.str());
  }
  size_t count = static_cast<size_t>(image.width) * image.height;
  if (image.pixels.size() != count) {
    std::ostringstream text;
    text << " has " << image.pixels.size() << " pixels. It must have " << count << ".";
    throw grayError(image, text.str());
  }
}

// A run of edge pixels can have gaps of this number of steps (pixels), for example where text or a
// fold touches the edge.
constexpr int kSegmentGap = 3;

// The first and the last step of the longest run of steps with edge pixels in `counts` (a count of
// the steps before each step, as in Profile), with gaps of kSegmentGap steps or less. The last step
// is before the first step when no step has an edge pixel.
std::pair<int, int> longestRun(const std::vector<int>& counts) {
  int steps = static_cast<int>(counts.size()) - 1;
  int bestFirst = 0, bestLast = -1, first = 0, last = -kSegmentGap - 2;
  for (int k = 0; k < steps; k++) {
    if (counts[k + 1] == counts[k]) continue;
    if (k - last - 1 > kSegmentGap) first = k;
    last = k;
    if (last - first > bestLast - bestFirst) bestFirst = first, bestLast = last;
  }
  return {bestFirst, bestLast};
}

}  // namespace

GrayImage detectionImage(const Image& image) { return grayCopy(image, kDetectEdge); }

GrayImage grayCopy(const Image& image, int maxEdge) {
  Size size = fitSize({image.width, image.height}, INT64_MAX, maxEdge);
  Image small;
  const Image* source = &image;
  if (size.width != image.width || size.height != image.height) {
    small = downscale(image, size);
    source = &small;
  }
  GrayImage gray{size.width, size.height, std::vector<uint8_t>(static_cast<size_t>(size.width) * size.height)};
  for (int y = 0; y < size.height; y++) {
    const uint8_t* in = source->row(y);
    uint8_t* out = gray.pixels.data() + static_cast<size_t>(y) * size.width;
    for (int x = 0; x < size.width; x++, in += 3) {
      // Rec. 601 luma, in 8-bit fixed point.
      out[x] = static_cast<uint8_t>((77 * in[0] + 150 * in[1] + 29 * in[2] + 128) >> 8);
    }
  }
  return gray;
}

Detection detectPage(const GrayImage& image) {
  checkGray(image);
  if (std::min(image.width, image.height) < kMinEdge) return {};

  Gradients g = gradientsOf(image);
  std::vector<Line> lines = findLines(g);
  std::vector<Profile> profiles;
  profiles.reserve(lines.size());
  for (const Line& line : lines) profiles.push_back(profileOf(g, line));

  int n = static_cast<int>(lines.size());
  double minDistance = 0.1 * std::min(image.width, image.height);
  // The pairs of lines that can be opposite sides.
  std::vector<std::pair<int, int>> pairs;
  for (int i = 0; i < n; i++) {
    for (int j = i + 1; j < n; j++) {
      if (angleBetween(lines[i], lines[j]) > kMaxOppositeAngle) continue;
      // The distance between the lines at the centre of the image.
      double cx = image.width / 2.0, cy = image.height / 2.0;
      double di = lines[i].nx * cx + lines[i].ny * cy - lines[i].d;
      double dj = lines[j].nx * cx + lines[j].ny * cy - lines[j].d;
      double same = lines[i].nx * lines[j].nx + lines[i].ny * lines[j].ny >= 0 ? 1 : -1;
      if (std::abs(di - same * dj) < minDistance) continue;
      pairs.emplace_back(i, j);
    }
  }

  Candidate best;
  bool any = false;
  double imageArea = static_cast<double>(image.width) * image.height;
  for (size_t p = 0; p < pairs.size(); p++) {
    for (size_t q = p + 1; q < pairs.size(); q++) {
      auto [a, b] = pairs[p];
      auto [c, d] = pairs[q];
      if (a == c || a == d || b == c || b == d) continue;
      Candidate candidate;
      if (!makeCandidate(lines, a, b, c, d, image.width, image.height, candidate)) continue;
      Point inside{0, 0};
      for (Point corner : candidate.corners) inside = {inside.x + corner.x / 4, inside.y + corner.y / 4};
      // The four sides must have the same polarity: a page is lighter than all of the area around
      // it, or darker. An outline that mixes the sides of two objects (the page and a table edge)
      // often has sides of the two polarities.
      double lighter = 1, darker = 1;
      for (int k = 0; k < 4; k++) {
        int line = candidate.lines[k];
        Support support = sideSupport(lines[line], profiles[line], candidate.corners[k],
                                      candidate.corners[(k + 1) % 4], inside);
        lighter = std::min(lighter, support.lighterInside);
        darker = std::min(darker, support.darkerInside);
      }
      double weakest = std::max(lighter, darker);
      double area = 0;
      for (int k = 0; k < 4; k++) {
        const Point &s = candidate.corners[k], &t = candidate.corners[(k + 1) % 4];
        area += (s.x * t.y - t.x * s.y) / 2;
      }
      candidate.confidence = weakest;
      // Of two outlines with the same support, the larger one is more probably the page, and an
      // outline in the page (a box on a form) is smaller.
      candidate.rank = weakest * std::sqrt(area / imageArea);
      if (!any || candidate.rank > best.rank) {
        best = candidate;
        any = true;
      }
    }
  }
  if (!any) return {};

  Detection result;
  result.confidence = best.confidence;
  if (best.confidence < kMinConfidence) return result;

  // Fit each side again, then intersect the fitted lines. Keep the first corners when a side does
  // not fit or the new shape is not a page.
  std::array<Line, 4> fitted;
  bool refined = true;
  for (int k = 0; k < 4 && refined; k++) {
    refined = refineSide(g, lines[best.lines[k]], best.corners[k], best.corners[(k + 1) % 4], fitted[k]);
  }
  std::array<Point, 4> corners = best.corners;
  if (refined) {
    std::vector<Line> sideLines(fitted.begin(), fitted.end());
    Candidate fit;
    // Sides 3 and 1 are one pair of opposite sides, sides 0 and 2 the other pair.
    if (makeCandidate(sideLines, 3, 1, 0, 2, image.width, image.height, fit)) corners = fit.corners;
  }
  for (Point& p : corners) {
    p.x = std::clamp(p.x, 0.0, static_cast<double>(image.width));
    p.y = std::clamp(p.y, 0.0, static_cast<double>(image.height));
  }
  // The move into the image can make a corner straight, which cropPage refuses.
  std::array<int, 4> unused{0, 1, 2, 3};
  if (!orderCorners(corners, unused)) return result;
  result.found = true;
  result.corners = toQuad(corners);
  return result;
}

namespace {

// Moves the corners from the pixels of `gray` to the pixels of an image of `width` x `height` that it
// is the area-average downscale of. The downscale keeps the edges of the image at the same place,
// thus one scale for each direction maps the corners.
Detection scaleCorners(Detection result, const GrayImage& gray, int width, int height) {
  if (!result.found) return result;
  double sx = static_cast<double>(width) / gray.width, sy = static_cast<double>(height) / gray.height;
  for (Point* p : {&result.corners.topLeft, &result.corners.topRight, &result.corners.bottomRight,
                   &result.corners.bottomLeft}) {
    p->x = std::min(p->x * sx, static_cast<double>(width));
    p->y = std::min(p->y * sy, static_cast<double>(height));
  }
  return result;
}

}  // namespace

Detection detectPage(const Image& image) {
  GrayImage gray = detectionImage(image);
  return scaleCorners(detectPage(gray), gray, image.width, image.height);
}

Detection detectPage(const Photo& photo) {
  Detection result = detectPage(photo.image);
  if (!result.found) return result;
  double sx = static_cast<double>(photo.source.width) / photo.image.width;
  double sy = static_cast<double>(photo.source.height) / photo.image.height;
  for (Point* p : {&result.corners.topLeft, &result.corners.topRight, &result.corners.bottomRight,
                   &result.corners.bottomLeft}) {
    p->x = std::min(p->x * sx, static_cast<double>(photo.source.width));
    p->y = std::min(p->y * sy, static_cast<double>(photo.source.height));
  }
  return result;
}

std::vector<Segment> findSegments(const GrayImage& image) {
  checkGray(image);
  std::vector<Segment> segments;
  if (std::min(image.width, image.height) < kMinEdge) return segments;
  Gradients g = gradientsOf(image);
  // The same minimum length as the votes of a line in findLines.
  int minLength = std::max(12, std::min(image.width, image.height) / 10);
  for (const Line& line : findLines(g)) {
    // An edge has one polarity along its length: the page is lighter than the area on one side.
    Profile profile = profileOf(g, line);
    std::pair<int, int> positive = longestRun(profile.positive), negative = longestRun(profile.negative);
    auto [first, last] = positive.second - positive.first >= negative.second - negative.first ? positive : negative;
    if (last - first + 1 < minLength) continue;
    double ux = -line.ny, uy = line.nx;
    auto at = [&](double s) { return Point{line.d * line.nx + s * ux, line.d * line.ny + s * uy}; };
    Point a = at(profile.start + first), b = at(profile.start + last + 1);
    Line fitted;
    if (refineSide(g, line, a, b, fitted)) {
      auto onto = [&](Point p) {
        double off = fitted.nx * p.x + fitted.ny * p.y - fitted.d;
        return Point{p.x - off * fitted.nx, p.y - off * fitted.ny};
      };
      a = onto(a);
      b = onto(b);
    }
    for (Point* p : {&a, &b}) {
      p->x = std::clamp(p->x, 0.0, static_cast<double>(image.width));
      p->y = std::clamp(p->y, 0.0, static_cast<double>(image.height));
    }
    segments.push_back({a, b});
  }
  return segments;
}

std::vector<Segment> findSegments(const Photo& photo) {
  GrayImage gray = detectionImage(photo.image);
  std::vector<Segment> segments = findSegments(gray);
  double sx = static_cast<double>(photo.source.width) / gray.width;
  double sy = static_cast<double>(photo.source.height) / gray.height;
  for (Segment& s : segments) {
    for (Point* p : {&s.start, &s.end}) {
      p->x = std::min(p->x * sx, static_cast<double>(photo.source.width));
      p->y = std::min(p->y * sy, static_cast<double>(photo.source.height));
    }
  }
  return segments;
}


void checkGrayFrame(const GrayFrame& frame) {
  if (frame.pixels == nullptr || frame.byteCount == 0) {
    throw std::invalid_argument("The camera frame has no pixels.");
  }
  checkImageSize(frame.width, frame.height);
  if (frame.rowStride < frame.width) {
    std::ostringstream text;
    text << "The row stride " << frame.rowStride << " of the camera frame is less than its width " << frame.width
         << ".";
    throw std::invalid_argument(text.str());
  }
  size_t needed = static_cast<size_t>(frame.rowStride) * (frame.height - 1) + frame.width;
  if (frame.byteCount < needed) {
    std::ostringstream text;
    text << "The camera frame " << frame.width << " x " << frame.height << " needs " << needed
         << " bytes with a row stride of " << frame.rowStride << ". It has " << frame.byteCount << ".";
    throw std::invalid_argument(text.str());
  }
  int r = frame.rotation;
  if (r != 0 && r != 90 && r != 180 && r != 270) {
    std::ostringstream text;
    text << "The rotation " << r << " is not valid. It must be 0, 90, 180 or 270.";
    throw std::invalid_argument(text.str());
  }
}

double frameLightLevel(const GrayFrame& frame) {
  checkGrayFrame(frame);
  uint64_t sum = 0;
  for (int y = 0; y < frame.height; y++) {
    const uint8_t* row = frame.pixels + static_cast<size_t>(y) * frame.rowStride;
    for (int x = 0; x < frame.width; x++) sum += row[x];
  }
  return sum / (255.0 * frame.width * frame.height);
}

FrameDetection detectFrame(const GrayFrame& frame) {
  double lightLevel = frameLightLevel(frame);
  int r = frame.rotation;

  // The upright gray copy. A clockwise turn of 90 degrees moves the memory pixel (x, y) to
  // (height - 1 - y, x) of the upright image.
  bool swap = r == 90 || r == 270;
  int width = swap ? frame.height : frame.width, height = swap ? frame.width : frame.height;
  std::vector<uint8_t> upright(static_cast<size_t>(width) * height);
  auto at = [&](int x, int y) { return frame.pixels[static_cast<size_t>(y) * frame.rowStride + x]; };
  for (int y = 0; y < height; y++) {
    uint8_t* out = upright.data() + static_cast<size_t>(y) * width;
    for (int x = 0; x < width; x++) {
      if (r == 0) out[x] = at(x, y);
      else if (r == 90) out[x] = at(y, frame.height - 1 - x);
      else if (r == 180) out[x] = at(frame.width - 1 - x, frame.height - 1 - y);
      else out[x] = at(frame.width - 1 - y, x);
    }
  }

  // The same size and the same downscale as detectionImage, thus the same gray image as for a
  // photo with these pixels.
  Size size = fitSize({width, height}, INT64_MAX, kDetectEdge);
  GrayImage gray{size.width, size.height, {}};
  if (size.width == width && size.height == height) gray.pixels = std::move(upright);
  else gray.pixels = downscaleGray(upright.data(), width, height, size);

  return {scaleCorners(detectPage(gray), gray, width, height), width, height, lightLevel};
}

}  // namespace pipeline
