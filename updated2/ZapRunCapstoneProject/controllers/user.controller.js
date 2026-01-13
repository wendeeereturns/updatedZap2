const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const validator = require("validator");
const User = require("../models/userModel");
const Otp = require("../models/otpModel");
const sendOtp = require("../utils/sendOtp");
const Artisan = require("../models/Artisan");
const User = require("../models/User");

// Create token
const createToken = (_id) => {
  return jwt.sign({ _id }, process.env.SECRET, { expiresIn: "2d" });
};

// Register User
const registerUser = async (req, res) => {
  const { fullname, email, password } = req.body;

  try {
    if (!fullname || !email || !password)
      return res.status(400).json({ message: "All fields must be filled" });

    if (!validator.isEmail(email))
      return res.status(400).json({ message: "Email is not valid" });

    if (!validator.isStrongPassword(password))
      return res.status(400).json({
        message:
          "Password must include special characters, lowercase, uppercase and be minimum 8 characters",
      });

    const exists = await User.findOne({ email });
    if (exists) res.status(400).json({ message: "Email already in use" });

    const user = await User.create({ fullname, email, password });

    sendOtp(user.email, res);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Resend Otp for email verification
const resendOtp = async (req, res) => {
  const { email } = req.body;

  if (!email) return res.status(400).json({ message: "Email is missing" });

  try {
    // delete any otp record before resending otp
    await Otp.deleteMany({ email });

    await sendOtp(email, res);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Verify User
const verifyEmail = async (req, res) => {
  const { email, otp } = req.body;

  try {
    if (!email || !otp)
      return res.status(400).json({ message: "Please fill in OTP fields!!!" });

    const otpRecord = await Otp.find({ email });
    if (otpRecord.length <= 0)
      return res.status(400).json({
        message:
          "User record does not exist or has been verified already. Please sign up or log in.",
      });

    const hashedOtp = otpRecord[0].otp;

    const validOtp = await bcrypt.compare(otp, hashedOtp);
    if (!validOtp)
      return res
        .status(400)
        .json({ message: "Invalid otp, confirm the code in your inbox" });

    // Mark enail as verified
    await User.updateOne({ email }, { isVerified: true });

    // Delete otp Record
    await Otp.deleteMany({ email });

    const user = await User.findOne({ email });

    // create token
    const token = createToken(user._id);
    res.status(200).json({ email, token });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Login User
const loginUser = async (req, res) => {
  const { email, password } = req.body;

  try {
    if (!email || !password)
      return res.status(400).json({ message: "Please fill in all fields!!!" });

    const user = await User.findOne({ email });

    if (!user) return res.status(400).json({ message: "Incorrect email" });

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    // create token
    const token = createToken(user._id);
    res.status(200).json({ email, token });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// ===========================================
// the "Find your local Expert" Page
// ===========================================

// Search Artisans
const searchArtisans = async (req, res) => {
  try {
    const {
      location, // "Enter your Location"
      service, // "Choose a Service"
      sortBy, // "Best match", "rating", "reviews"
      professions, // Filter by Service: electrician, plumber, painter
      distance, // Filter by Distance: <5km, 5-20km, >40km
      userLat, // User's latitude for distance calculation
      userLon, // User's longitude for distance calculation
      page = 1,
      limit = 12,
    } = req.query;

    // Build query - only show approved artisans who can accept jobs
    const query = {
      eligibilityStatus: "approved",
      canAcceptJobs: true,
      isActive: true,
    };

    // Filter by service (from dropdown or checkboxes)
    if (service) {
      query.profession = service.toLowerCase();
    }

    // Filter by multiple professions (checkboxes)
    if (professions) {
      const professionArray = Array.isArray(professions)
        ? professions
        : professions.split(",");
      query.profession = { $in: professionArray };
    }

    // Filter by location (city or state)
    if (location) {
      query.$or = [
        // if user type in location we match and filter with RegularExpression keyword and regardless of the indentation, hence "i"(means case insensitive)
        { "location.city": new RegExp(location, "i") },
        { "location.state": new RegExp(location, "i") },
        { "location.address": new RegExp(location, "i") },
      ];
    }

    // Fetch artisans from database(excluding those data below)
    let artisans = await Artisan.find(query).select(
      "-password -documents -eligibilityStatus -approvedBy -rejectionReason"
    );

    // Filter by distance if user location provided
    if (distance && userLat && userLon) {
      // Coordinates often come as strings, so we convert them to numbers.
      const userLatNum = parseFloat(userLat);
      const userLonNum = parseFloat(userLon);

      // This loops through every artisan and keeps only the ones that match the distance condition.
      artisans = artisans.filter((artisan) => {
        if (
          !artisan.location.coordinates?.latitude ||
          !artisan.location.coordinates?.longitude
        ) {
          return false;
        }
        //uses the Haversine formula to calculate distance in kilometers
        const dist = Artisan.calculateDistance(
          userLatNum,
          userLonNum,
          artisan.location.coordinates.latitude,
          artisan.location.coordinates.longitude
        );

        if (distance === "under5") return dist < 5;
        if (distance === "5to20") return dist >= 5 && dist <= 20;
        if (distance === "over40") return dist > 40;
        return true;
      });

      // Add distance to each artisan so frontend can display e.g '2km away'
      artisans = artisans.map((artisan) => {
        const dist = Artisan.calculateDistance(
          userLatNum,
          userLonNum,
          artisan.location.coordinates.latitude,
          artisan.location.coordinates.longitude
        );
        return {
          // converts Mongoose document to plain JS object
          ...artisan.toObject(),
          // rounds to 2 decimal places
          distance: parseFloat(dist.toFixed(2)),
        };
      });
    }

    // Sorting (matching "Sort by" dropdown)
    switch (sortBy) {
      case "rating":
        artisans.sort((a, b) => b.rating - a.rating);
        break;
      case "reviews":
        artisans.sort((a, b) => b.reviewCount - a.reviewCount);
        break;
      case "distance":
        if (distance && userLat && userLon) {
          artisans.sort((a, b) => (a.distance || 999) - (b.distance || 999));
        }
        break;
      case "best_match":
      default:
        // Best match: combination of rating and review count
        artisans.sort((a, b) => {
          const scoreA =
            a.rating * 0.6 + Math.min(a.reviewCount / 100, 5) * 0.4;
          const scoreB =
            b.rating * 0.6 + Math.min(b.reviewCount / 100, 5) * 0.4;
          return scoreB - scoreA;
        });
    }

    // Pagination (split into pages)
    const total = artisans.length;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;
    const paginatedArtisans = artisans.slice(startIndex, endIndex);

    res.status(200).json({
      success: true,
      count: paginatedArtisans.length,
      total,
      page: parseInt(page),
      pages: Math.ceil(total / limit),
      data: paginatedArtisans,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error searching artisans",
      error: error.message,
    });
  }
};

// Get Top Rated Experts (for "Top Rated Experts" section)
const getTopRatedExperts = async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 6;

    const artisans = await Artisan.find({
      eligibilityStatus: "approved",
      canAcceptJobs: true,
      isActive: true,
      rating: { $gte: 3.5 }, // At least 3.5 stars
    })
      .select(
        "-password -documents -eligibilityStatus -approvedBy -rejectionReason"
      )
      .sort({ rating: -1, reviewCount: -1 })
      .limit(limit);

    res.status(200).json({
      success: true,
      count: artisans.length,
      data: artisans,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching top rated experts",
      error: error.message,
    });
  }
};

// Get Artisan Public Profile (for "View Profile" button)
const getArtisanProfile = async (req, res) => {
  try {
    const artisan = await Artisan.findOne({
      _id: req.params.id,
      eligibilityStatus: "approved",
      canAcceptJobs: true,
      isActive: true,
    }).select(
      "-password -documents -eligibilityStatus -approvedBy -approvedAt -rejectionReason"
    );

    if (!artisan) {
      return res.status(404).json({
        success: false,
        message: "Artisan not found or not available",
      });
    }

    res.status(200).json({
      success: true,
      data: artisan,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching artisan profile",
      error: error.message,
    });
  }
};

// Get Available Services (for "Choose a Service" dropdown)
const getAvailableServices = async (req, res) => {
  try {
    const services = await Artisan.distinct("profession", {
      eligibilityStatus: "approved",
      canAcceptJobs: true,
      isActive: true,
    });

    // Count artisans per service
    const serviceCounts = await Promise.all(
      services.map(async (service) => {
        const count = await Artisan.countDocuments({
          profession: service,
          eligibilityStatus: "approved",
          canAcceptJobs: true,
          isActive: true,
        });
        return {
          value: service,
          label: service.charAt(0).toUpperCase() + service.slice(1),
          count,
        };
      })
    );

    res.status(200).json({
      success: true,
      data: serviceCounts,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching services",
      error: error.message,
    });
  }
};

// Get Available Locations (for "Enter your Location" dropdown)
const getAvailableLocations = async (req, res) => {
  try {
    const cities = await Artisan.distinct("location.city", {
      eligibilityStatus: "approved",
      canAcceptJobs: true,
      isActive: true,
      "location.city": { $exists: true, $ne: "" },
    });

    const states = await Artisan.distinct("location.state", {
      eligibilityStatus: "approved",
      canAcceptJobs: true,
      isActive: true,
      "location.state": { $exists: true, $ne: "" },
    });

    res.status(200).json({
      success: true,
      data: {
        cities: cities.sort(),
        states: states.sort(),
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching locations",
      error: error.message,
    });
  }
};

// Get Filter Options (for sidebar filters)
const getFilterOptions = async (req, res) => {
  try {
    // Get available professions for "Filter by Service"
    const professions = await Artisan.distinct("profession", {
      eligibilityStatus: "approved",
      canAcceptJobs: true,
      isActive: true,
    });

    const professionOptions = professions.map((prof) => ({
      value: prof,
      label: prof.charAt(0).toUpperCase() + prof.slice(1),
    }));

    res.status(200).json({
      success: true,
      data: {
        sortOptions: [
          { value: "best_match", label: "Best match" },
          { value: "rating", label: "Highest rated" },
          { value: "reviews", label: "Most reviewed" },
          { value: "distance", label: "Nearest to you" },
        ],
        professionOptions,
        distanceOptions: [
          { value: "under5", label: "< 5km" },
          { value: "5to20", label: "5km - 20km" },
          { value: "over40", label: "> 40km" },
        ],
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error fetching filter options",
      error: error.message,
    });
  }
};

module.exports = {
  registerUser,
  resendOtp,
  verifyEmail,
  loginUser,
  searchArtisans,
  getTopRatedExperts,
  getArtisanProfile,
  getAvailableServices,
  getAvailableLocations,
  getFilterOptions,
};
