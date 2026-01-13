const express = require("express");
const router = express.Router();
const {
  searchArtisans,
  getTopRatedExperts,
  getArtisanProfile,
  getAvailableServices,
  getAvailableLocations,
  getFilterOptions,
} = require("../controllers/user.controller");

// All these routes are PUBLIC - no authentication required

// Main search endpoint
router.get("/artisans", searchArtisans);

// Top rated experts (for "Top Rated Experts" section)
router.get("/artisans/top-rated", getTopRatedExperts);

// Individual artisan profile (for "View Profile" button)
router.get("/artisans/:id", getArtisanProfile);

// Get services for dropdown (for "Choose a Service")
router.get("/services", getAvailableServices);

// Get locations for dropdown (for "Enter your Location")
router.get("/locations", getAvailableLocations);

// Get all filter options (for sidebar)
router.get("/filters", getFilterOptions);

module.exports = router;
